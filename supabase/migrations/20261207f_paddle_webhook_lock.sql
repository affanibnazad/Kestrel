-- Kestrel 20261207f: Paddle webhook handles one event at a time.
-- Found in the sandbox test payment on 7 Dec 2026: two Paddle events for one checkout arrived together; the second one
-- failed with duplicate key value violates unique constraint "subscriptions_provider_sub". Paddle resends it, so no data
-- was lost, but every first payment would log an error. Same function as 20261207d, plus one transaction-scoped lock.
-- Safe to run again. Rollback: run section 11 of 20261207d_billing_core.sql again.

create or replace function public.paddle_webhook(payload text, ts text, h1 text) returns text
language plpgsql security definer set search_path = public, vault, extensions as $$
declare
  st billing_settings; secret text; body jsonb; d jsonb; ev text; eid text; at timestamptz; t uuid; pid uuid; p payments;
  s subscriptions; pl text; status_in text; status_out text; res text; test boolean; sub_ref text;
begin
  select * into st from billing_settings where id;
  if st.paddle_hook_secret_id is null then raise exception 'Payments are not set up yet'; end if;
  select decrypted_secret into secret from vault.decrypted_secrets where id = st.paddle_hook_secret_id;
  if ts !~ '^\d{9,11}$' or h1 !~ '^[0-9a-f]{64}$'
     or encode(extensions.hmac(convert_to(ts || ':' || payload, 'UTF8'), convert_to(secret, 'UTF8'), 'sha256'), 'hex') <> h1 then
    raise exception 'Bad signature';
  end if;
  if abs(extract(epoch from now()) - ts::bigint) > 300 then raise exception 'Bad signature: too old'; end if;
  body := payload::jsonb;
  eid := body ->> 'event_id'; ev := body ->> 'event_type'; d := body -> 'data';
  at := coalesce((body ->> 'occurred_at')::timestamptz, now());
  test := st.paddle_env = 'sandbox';
  if eid is null or ev is null then return 'not an event'; end if;
  -- One Paddle event at a time: Paddle can send transaction.completed and subscription.created in the same second,
  -- and two at once both saw no subscription row and both inserted it (duplicate key on subscriptions_provider_sub).
  perform pg_advisory_xact_lock(hashtext('kestrel:paddle_webhook'));
  insert into billing_events (provider, event_id, event_type, payload) values ('paddle', eid, ev, body) on conflict do nothing;
  if not found then return 'already handled'; end if;

  begin t := (d #>> '{custom_data,team_id}')::uuid; exception when others then t := null; end;
  begin pid := (d #>> '{custom_data,payment_id}')::uuid; exception when others then pid := null; end;

  if ev like 'subscription.%' then
    sub_ref := d ->> 'id';
    if t is null then select team_id into t from subscriptions where provider = 'paddle' and provider_sub_id = sub_ref; end if;
    if t is null or not exists (select 1 from teams where id = t) then res := 'no team';
    else
      select plan into pl from plan_prices where provider = 'paddle' and paddle_price_id = d #>> '{items,0,price,id}';
      status_in := d ->> 'status';
      status_out := case status_in when 'active' then 'active' when 'trialing' then 'active' when 'past_due' then 'past_due'
                      when 'paused' then 'paused' when 'canceled' then 'expired' else null end;
      if pl is null then res := 'unknown price';
      elsif status_out is null then res := 'unknown status';
      else
        if status_out = 'active' and d #>> '{scheduled_change,action}' = 'cancel' then status_out := 'cancelled'; end if;
        select * into s from subscriptions where team_id = t for update;
        if s.team_id is not null and s.provider = 'paddle' and s.provider_sub_id = sub_ref and s.last_event_at > at then
          res := 'older event ignored';
        else
          insert into subscriptions (team_id, provider, plan, status, current_period_end, cancel_at, provider_sub_id, provider_customer, last_event_at)
          values (t, 'paddle', pl, status_out, (d #>> '{current_billing_period,ends_at}')::timestamptz,
                  (d #>> '{scheduled_change,effective_at}')::timestamptz, sub_ref, d ->> 'customer_id', at)
          on conflict (team_id) do update set provider = 'paddle', plan = excluded.plan, status = excluded.status,
            current_period_end = coalesce(excluded.current_period_end, case when excluded.status = 'expired' then coalesce((d ->> 'canceled_at')::timestamptz, now()) end, subscriptions.current_period_end),
            cancel_at = excluded.cancel_at, provider_sub_id = excluded.provider_sub_id,
            provider_customer = coalesce(excluded.provider_customer, subscriptions.provider_customer), last_event_at = excluded.last_event_at, updated_at = now();
          perform public.sync_team_billing(t);
          res := 'subscription ' || status_out;
        end if;
      end if;
    end if;

  elsif ev = 'transaction.completed' then
    select * into p from payments where provider = 'paddle' and (provider_ref = d ->> 'id' or (pid is not null and id = pid)) for update;
    if p.id is null and t is not null and exists (select 1 from teams where id = t) then
      -- A renewal: Paddle made this transaction itself, so there is no pending row.
      select plan into pl from plan_prices where provider = 'paddle' and paddle_price_id = d #>> '{items,0,price,id}';
      if pl is null then return 'unknown price'; end if;
      insert into payments (team_id, provider, plan, months, currency, amount_minor, provider_ref)
      values (t, 'paddle', pl, 1, 'USD', 0, d ->> 'id') returning * into p;
    end if;
    if p.id is null then res := 'no team';
    elsif p.status = 'paid' then res := 'already paid';
    else
      update payments set status = 'paid', paid_at = coalesce((d ->> 'billed_at')::timestamptz, now()), provider_ref = d ->> 'id',
        currency = case when d ->> 'currency_code' in ('USD', 'BDT') then d ->> 'currency_code' else currency end,
        amount_minor = coalesce(nullif(d #>> '{details,totals,grand_total}', '')::integer, nullif(d #>> '{details,totals,total}', '')::integer, amount_minor),
        tax_minor = coalesce(nullif(d #>> '{details,totals,tax}', '')::integer, 0),
        usd_cents = case when d ->> 'currency_code' = 'USD' then
          coalesce(nullif(d #>> '{details,totals,subtotal}', '')::integer, 0) - coalesce(nullif(d #>> '{details,totals,discount}', '')::integer, 0)
          else null end,
        period_start = (d #>> '{billing_period,starts_at}')::timestamptz, period_end = (d #>> '{billing_period,ends_at}')::timestamptz,
        test_mode = test
      where id = p.id returning * into p;
      res := 'paid; ' || public.billing_commission(p);
      -- The first payment can arrive before subscription.created: give access now, until the period end Paddle sent.
      if p.period_end is not null and not exists (select 1 from subscriptions where team_id = p.team_id and provider = 'paddle' and current_period_end >= p.period_end) then
        insert into subscriptions (team_id, provider, plan, status, current_period_end, provider_sub_id, provider_customer, last_event_at)
        values (p.team_id, 'paddle', p.plan, 'active', p.period_end, d ->> 'subscription_id', d ->> 'customer_id', null)
        on conflict (team_id) do update set provider = 'paddle', plan = excluded.plan, status = 'active',
          current_period_end = greatest(coalesce(subscriptions.current_period_end, excluded.current_period_end), excluded.current_period_end),
          provider_sub_id = coalesce(excluded.provider_sub_id, subscriptions.provider_sub_id),
          provider_customer = coalesce(excluded.provider_customer, subscriptions.provider_customer), updated_at = now();
        perform public.sync_team_billing(p.team_id);
      end if;
    end if;

  elsif ev in ('adjustment.created', 'adjustment.updated') then
    if d ->> 'action' = 'refund' and d ->> 'status' = 'approved' then
      update payments set status = 'refunded', refunded_at = now()
      where provider = 'paddle' and provider_ref = d ->> 'transaction_id' and status = 'paid' returning * into p;
      if p.id is null then res := 'no paid payment';
      else perform public.billing_reverse_commission(p); res := 'refunded'; end if;
    else res := 'adjustment ignored';
    end if;

  else res := 'ignored';
  end if;

  update billing_events set result = left(res, 200) where provider = 'paddle' and event_id = eid;
  return res;
end $$;
revoke all on function public.paddle_webhook(text, text, text) from public;
grant execute on function public.paddle_webhook(text, text, text) to anon, authenticated;
