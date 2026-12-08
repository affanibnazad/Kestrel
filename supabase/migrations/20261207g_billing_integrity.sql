-- Kestrel 20261207g: payment integrity fixes from the 7 Dec 2026 security review (before PR 85 goes live).
-- 1. paddle_webhook: a pending payment matches only the transaction id Kestrel's server saved (billing_attach), the price
--    must match the plan, and the team comes only from Kestrel's records. Before, custom_data was trusted, and the
--    client-side token is public: someone could pay for Starter with custom_data pointing at their pending Pro payment.
--    Keeps the one-event-at-a-time lock from 20261207f.
-- 2. bkash_refunded: takes off only the time the refunded payment still gives, converted to the current plan, instead of
--    always p.months (wrong after a plan change, and it also took off time already used up).
-- Safe to run again. Rollback: run 20261207f and section 5 of 20261207e again.

create or replace function public.paddle_webhook(payload text, ts text, h1 text) returns text
language plpgsql security definer set search_path = public, vault, extensions as $$
declare
  st billing_settings; secret text; body jsonb; d jsonb; ev text; eid text; at timestamptz; t uuid; p payments;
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

  -- The team comes only from Kestrel's own records, never from custom_data: the client-side token is public, so anyone
  -- can open a Paddle checkout in their browser and put any team or payment id in custom_data.
  t := null;

  if ev like 'subscription.%' then
    sub_ref := d ->> 'id';
    select team_id into t from subscriptions where provider = 'paddle' and provider_sub_id = sub_ref;
    -- A new subscription: the transaction that started it must be one Kestrel's server created (billing_attach).
    if t is null then select team_id into t from payments where provider = 'paddle' and provider_ref = d ->> 'transaction_id'; end if;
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
    -- Only the transaction id Kestrel's server saved (billing_attach) matches a pending payment.
    select * into p from payments where provider = 'paddle' and provider_ref = d ->> 'id' for update;
    select plan into pl from plan_prices where provider = 'paddle' and paddle_price_id = d #>> '{items,0,price,id}';
    if p.id is null and d ->> 'subscription_id' is not null then
      -- A renewal or plan change: Paddle made this transaction for a subscription Kestrel already knows.
      select team_id into t from subscriptions where provider = 'paddle' and provider_sub_id = d ->> 'subscription_id';
    end if;
    if p.id is null and t is not null and exists (select 1 from teams where id = t) then
      if pl is null then return 'unknown price'; end if;
      insert into payments (team_id, provider, plan, months, currency, amount_minor, provider_ref)
      values (t, 'paddle', pl, 1, 'USD', 0, d ->> 'id') returning * into p;
    end if;
    if p.id is null then res := 'no team';
    elsif pl is distinct from p.plan then res := 'price does not match the plan';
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

create or replace function public.bkash_refunded(server_secret text, p_payment uuid, p_refund_trx text, p_raw jsonb) returns text
language plpgsql security definer set search_path = public as $$
declare p payments; s subscriptions; left_s numeric; pay_val numeric; cur_val numeric;
begin
  if not public.mail_server_ok(server_secret) then raise exception 'Not allowed'; end if;
  update payments set status = 'refunded', refunded_at = now() where id = p_payment and provider = 'bkash' and status = 'paid' returning * into p;
  if p.id is null then return 'no paid payment'; end if;
  insert into billing_events (provider, event_id, event_type, payload, result)
  values ('bkash', coalesce(p_refund_trx, 'refund:' || p.id::text), 'refund', coalesce(p_raw, '{}'::jsonb), 'refunded') on conflict do nothing;
  perform public.billing_reverse_commission(p);
  select * into s from subscriptions where team_id = p.team_id and provider = 'bkash' for update;
  if s.team_id is not null then
    -- Take off only the time this payment still gives: the part of its own period that is not used yet. If the team
    -- changed plan since, bkash_paid converted that time by monthly price, so convert it the same way (a chain of
    -- changes A -> B -> C multiplies out to price(A) / price(C)). A payment whose period is over takes nothing off.
    left_s := greatest(0, extract(epoch from p.period_end - greatest(now(), coalesce(p.period_start, p.paid_at, now()))));
    if s.plan <> p.plan then
      select amount_minor into pay_val from plan_prices where provider = 'bkash' and plan = p.plan and months = 1;
      select amount_minor into cur_val from plan_prices where provider = 'bkash' and plan = s.plan and months = 1;
      left_s := case when pay_val > 0 and cur_val > 0 then left_s * pay_val / cur_val else 0 end;
    end if;
    update subscriptions set current_period_end = greatest(now(), current_period_end - make_interval(secs => left_s)),
      cancel_at = greatest(now(), current_period_end - make_interval(secs => left_s)), updated_at = now()
    where team_id = p.team_id;
    perform public.sync_team_billing(p.team_id);
  end if;
  return 'refunded';
end $$;
revoke all on function public.bkash_refunded(text, uuid, text, jsonb) from public, anon, authenticated;
grant execute on function public.bkash_refunded(text, uuid, text, jsonb) to anon, authenticated;
