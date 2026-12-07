-- Rollback for 20261207e_billing_bkash.sql: removes the bKash functions and puts back the 20261207d versions of
-- billing_begin, sync_team_billing and billing_admin. Payments and subscriptions already recorded stay.
drop function if exists public.bkash_refunded(text, uuid, text, jsonb);
drop function if exists public.bkash_refund_info(uuid);
drop function if exists public.bkash_not_paid(text, uuid, text, text);
drop function if exists public.bkash_paid(text, uuid, text, text, integer, jsonb);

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
    billing_status = s.status,
    -- Manage billing: Paddle's portal, opened through Kestrel so the link is always fresh. bKash has no portal.
    billing_portal = case when s.provider = 'paddle' and s.provider_customer is not null then '/api/billing/portal' else null end
  where id = t;
end $$;
revoke all on function public.sync_team_billing(uuid) from public, anon, authenticated;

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
  select email into em from auth.users where id = auth.uid();
  insert into payments (team_id, started_by, provider, plan, months, currency, amount_minor, usd_cents)
  values (t, auth.uid(), pr.provider, pr.plan, pr.months, pr.currency, pr.amount_minor, pr.usd_cents)
  returning id into pay_id;
  return json_build_object('payment_id', pay_id, 'team_id', t, 'email', em, 'plan', pr.plan, 'provider', pr.provider,
    'months', pr.months, 'currency', pr.currency, 'amount_minor', pr.amount_minor, 'paddle_price_id', pr.paddle_price_id,
    -- An active Paddle subscription changes plan in place instead of starting a second one.
    'paddle_sub', case when s.provider = 'paddle' and s.status in ('active', 'past_due') then s.provider_sub_id end,
    'paddle_customer', case when s.provider = 'paddle' then s.provider_customer end);
end $$;
revoke all on function public.billing_begin(text, text, integer) from public, anon;
grant execute on function public.billing_begin(text, text, integer) to authenticated;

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
      select p.created_at, p.provider, p.plan, p.months, p.currency, p.amount_minor, p.status, p.test_mode, tm.name as team
      from payments p join teams tm on tm.id = p.team_id order by p.created_at desc limit 30) x), '[]'::json));
end $$;
revoke all on function public.billing_admin() from public, anon;
grant execute on function public.billing_admin() to authenticated;

notify pgrst, 'reload schema';
