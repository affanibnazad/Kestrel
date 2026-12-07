-- 20261207c_billing_bkash.sql
-- bKash (Bangladesh mobile money) on Kestrel's billing layer (20261207b). Needs 20261207b first.
--
-- bKash Tokenized Checkout cannot charge a wallet by itself: the customer enters their PIN for every payment. So a bKash
-- plan is prepaid: the owner pays for 1, 3 or 12 months, Kestrel shows a reminder before it ends, and the owner pays
-- again. Paying early adds the new months after the current end. Changing plan converts the days left into days of the
-- new plan by value (for example, 10 days of Pro become about 20 days of Starter).
--
-- The App's server talks to bKash (grant token, create, execute, query, refund) and reports here with the server secret.
-- This database checks that the amount and bKash payment id match the payment Kestrel started before giving access.

-- ---------- 1. a team that pays by card cannot also start bKash, and the other way round
create or replace function public.billing_begin(p_plan text, p_provider text, p_months integer) returns json
language plpgsql security definer set search_path = public, auth as $$
declare t uuid; pr plan_prices; pay_id uuid; s subscriptions; em text; recent integer;
begin
  select team_id into t from members where user_id = auth.uid() and role = 'owner' order by joined_at limit 1;
  if t is null then raise exception 'OWNER_ONLY: Only the team owner can choose and pay for a plan.'; end if;
  select * into pr from plan_prices where plan = p_plan and provider = p_provider and months = coalesce(p_months, 1) and active;
  if pr.plan is null or (pr.provider = 'paddle' and pr.paddle_price_id is null) then
    raise exception 'NOT_READY: This plan cannot be bought this way yet.';
  end if;
  select count(*) into recent from payments where team_id = t and created_at > now() - interval '10 minutes';
  if recent >= 10 then raise exception 'TOO_MANY: Too many checkouts just now. Please wait a few minutes.'; end if;
  select * into s from subscriptions where team_id = t;
  if p_provider = 'bkash' and s.provider = 'paddle' and s.status in ('active', 'past_due') then
    raise exception 'CARD_ACTIVE: Your team pays by card now. Cancel it in Manage billing first, then pay with bKash when it ends.';
  end if;
  if p_provider = 'paddle' and s.provider = 'bkash' and s.current_period_end > now() + interval '1 day' then
    raise exception 'BKASH_ACTIVE: Your team has paid with bKash until %. Switch to card payments after that date.', to_char(s.current_period_end, 'DD Mon YYYY');
  end if;
  select email into em from auth.users where id = auth.uid();
  insert into payments (team_id, started_by, provider, plan, months, currency, amount_minor, usd_cents)
  values (t, auth.uid(), pr.provider, pr.plan, pr.months, pr.currency, pr.amount_minor, pr.usd_cents)
  returning id into pay_id;
  return json_build_object('payment_id', pay_id, 'team_id', t, 'email', em, 'plan', pr.plan, 'provider', pr.provider,
    'months', pr.months, 'currency', pr.currency, 'amount_minor', pr.amount_minor, 'paddle_price_id', pr.paddle_price_id,
    'paddle_sub', case when s.provider = 'paddle' and s.status in ('active', 'past_due') then s.provider_sub_id end,
    'paddle_customer', case when s.provider = 'paddle' then s.provider_customer end);
end $$;
revoke all on function public.billing_begin(text, text, integer) from public, anon;
grant execute on function public.billing_begin(text, text, integer) to authenticated;

-- ---------- 2. the team follows its subscription; a bKash plan shows as "prepaid" (it ends, it does not renew)
create or replace function public.sync_team_billing(t uuid) returns void
language plpgsql security definer set search_path = public as $$
declare s subscriptions;
begin
  select * into s from subscriptions where team_id = t;
  if s.team_id is null then return; end if;
  update teams set
    plan = case when s.status = 'expired' then plan else s.plan end,
    chosen_plan = s.plan,
    paid_until = case when s.status = 'expired' then least(coalesce(s.current_period_end, now()), now()) else s.current_period_end end,
    billing_status = case when s.provider = 'bkash' and s.status = 'active' then 'prepaid' else s.status end,
    billing_portal = case when s.provider = 'paddle' and s.provider_customer is not null then '/api/billing/portal' else null end
  where id = t;
end $$;
revoke all on function public.sync_team_billing(uuid) from public, anon, authenticated;

-- ---------- 3. a bKash payment went through (after the server executed it and bKash said Completed)
create or replace function public.bkash_paid(server_secret text, p_payment uuid, p_ref text, p_trx text, p_amount_minor integer, p_raw jsonb)
returns text
language plpgsql security definer set search_path = public as $$
declare
  p payments; s subscriptions; st billing_settings; from_at timestamptz; left_s numeric; old_val numeric; new_val numeric; new_end timestamptz;
begin
  if not public.mail_server_ok(server_secret) then raise exception 'Not allowed'; end if;
  if coalesce(p_trx, '') !~ '^[A-Za-z0-9]{6,40}$' then raise exception 'Bad bKash transaction id'; end if;
  select * into p from payments where id = p_payment and provider = 'bkash' for update;
  if p.id is null then raise exception 'No such bKash payment'; end if;
  if p.status = 'paid' then return 'already paid'; end if;
  if p.provider_ref is distinct from p_ref then raise exception 'bKash payment id does not match'; end if;
  if p_amount_minor <> p.amount_minor then raise exception 'bKash amount % does not match %', p_amount_minor, p.amount_minor; end if;
  insert into billing_events (provider, event_id, event_type, payload, result) values ('bkash', p_trx, 'execute', coalesce(p_raw, '{}'::jsonb), 'paid')
  on conflict do nothing;
  if not found then return 'already handled'; end if;
  select * into st from billing_settings where id;

  -- Where the new months start: after the current bKash period if it has not ended, else now.
  select * into s from subscriptions where team_id = p.team_id for update;
  from_at := now();
  if s.team_id is not null and s.provider = 'bkash' and s.status = 'active' and s.current_period_end > now() then
    if s.plan = p.plan then
      from_at := s.current_period_end;
    else
      -- Days left on the old plan, converted by monthly value into days of the new plan.
      left_s := extract(epoch from s.current_period_end - now());
      select amount_minor into old_val from plan_prices where provider = 'bkash' and plan = s.plan and months = 1;
      select amount_minor into new_val from plan_prices where provider = 'bkash' and plan = p.plan and months = 1;
      if old_val > 0 and new_val > 0 then from_at := now() + make_interval(secs => left_s * old_val / new_val); end if;
    end if;
  end if;
  new_end := from_at + make_interval(months => p.months);

  update payments set status = 'paid', paid_at = now(), provider_trx = p_trx, period_start = from_at, period_end = new_end,
    test_mode = st.bkash_env = 'sandbox'
  where id = p.id returning * into p;
  insert into subscriptions (team_id, provider, plan, status, current_period_end, cancel_at, provider_sub_id, provider_customer, last_event_at)
  values (p.team_id, 'bkash', p.plan, 'active', new_end, new_end, null, null, now())
  on conflict (team_id) do update set provider = 'bkash', plan = excluded.plan, status = 'active', current_period_end = excluded.current_period_end,
    cancel_at = excluded.cancel_at, provider_sub_id = null, provider_customer = null, last_event_at = excluded.last_event_at, updated_at = now();
  perform public.sync_team_billing(p.team_id);
  return 'paid; ' || public.billing_commission(p);
end $$;
revoke all on function public.bkash_paid(text, uuid, text, text, integer, jsonb) from public, anon, authenticated;
grant execute on function public.bkash_paid(text, uuid, text, text, integer, jsonb) to anon, authenticated;

-- ---------- 4. the customer cancelled, or bKash said it failed
create or replace function public.bkash_not_paid(server_secret text, p_payment uuid, p_ref text, p_status text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.mail_server_ok(server_secret) then raise exception 'Not allowed'; end if;
  update payments set status = case when p_status = 'cancel' then 'cancelled' else 'failed' end
  where id = p_payment and provider = 'bkash' and status = 'pending' and provider_ref is not distinct from p_ref;
end $$;
revoke all on function public.bkash_not_paid(text, uuid, text, text) from public, anon, authenticated;
grant execute on function public.bkash_not_paid(text, uuid, text, text) to anon, authenticated;

-- ---------- 5. refunds (Owner -> Payments). The server checks the admin, asks bKash to refund, then records it here.
-- The refunded months are taken off the team's bKash period (never before now).
create or replace function public.bkash_refund_info(p_payment uuid) returns json
language plpgsql stable security definer set search_path = public as $$
declare p payments;
begin
  if not coalesce(public.is_admin(), false) then raise exception 'Only Kestrel admins can refund'; end if;
  select * into p from payments where id = p_payment and provider = 'bkash';
  if p.id is null or p.status <> 'paid' then raise exception 'Only a paid bKash payment can be refunded.'; end if;
  return json_build_object('payment_id', p.id, 'ref', p.provider_ref, 'trx', p.provider_trx, 'amount_minor', p.amount_minor);
end $$;
revoke all on function public.bkash_refund_info(uuid) from public, anon;
grant execute on function public.bkash_refund_info(uuid) to authenticated;

create or replace function public.bkash_refunded(server_secret text, p_payment uuid, p_refund_trx text, p_raw jsonb) returns text
language plpgsql security definer set search_path = public as $$
declare p payments; s subscriptions;
begin
  if not public.mail_server_ok(server_secret) then raise exception 'Not allowed'; end if;
  update payments set status = 'refunded', refunded_at = now() where id = p_payment and provider = 'bkash' and status = 'paid' returning * into p;
  if p.id is null then return 'no paid payment'; end if;
  insert into billing_events (provider, event_id, event_type, payload, result)
  values ('bkash', coalesce(p_refund_trx, 'refund:' || p.id::text), 'refund', coalesce(p_raw, '{}'::jsonb), 'refunded') on conflict do nothing;
  perform public.billing_reverse_commission(p);
  select * into s from subscriptions where team_id = p.team_id and provider = 'bkash' for update;
  if s.team_id is not null then
    update subscriptions set current_period_end = greatest(now(), current_period_end - make_interval(months => p.months)),
      cancel_at = greatest(now(), current_period_end - make_interval(months => p.months)), updated_at = now()
    where team_id = p.team_id;
    perform public.sync_team_billing(p.team_id);
  end if;
  return 'refunded';
end $$;
revoke all on function public.bkash_refunded(text, uuid, text, jsonb) from public, anon, authenticated;
grant execute on function public.bkash_refunded(text, uuid, text, jsonb) to anon, authenticated;

-- ---------- 6. Owner -> Payments shows the payment id (for refunds) and bKash receipt numbers
create or replace function public.billing_admin() returns json
language plpgsql stable security definer set search_path = public as $$
declare s billing_settings;
begin
  if not coalesce(public.is_admin(), false) then raise exception 'Only Kestrel admins can see payment settings'; end if;
  select * into s from billing_settings where id;
  return json_build_object(
    'paddle_env', s.paddle_env, 'paddle_api_last4', s.paddle_api_last4, 'paddle_hook_last4', s.paddle_hook_last4,
    'paddle_client_token', s.paddle_client_token, 'bkash_env', s.bkash_env, 'bkash_last4', s.bkash_last4,
    'prices', coalesce((select json_agg(json_build_object('plan', p.plan, 'provider', p.provider, 'months', p.months, 'currency', p.currency,
      'amount_minor', p.amount_minor, 'usd_cents', p.usd_cents, 'paddle_price_id', p.paddle_price_id, 'active', p.active)
      order by p.provider desc, array_position(array['starter', 'pro', 'agency'], p.plan), p.months) from plan_prices p), '[]'::json),
    'recent', coalesce((select json_agg(x order by x.created_at desc) from (
      select p.id, p.created_at, p.provider, p.plan, p.months, p.currency, p.amount_minor, p.status, p.test_mode, p.provider_trx as receipt, tm.name as team
      from payments p join teams tm on tm.id = p.team_id order by p.created_at desc limit 30) x), '[]'::json));
end $$;
revoke all on function public.billing_admin() from public, anon;
grant execute on function public.billing_admin() to authenticated;

notify pgrst, 'reload schema';
