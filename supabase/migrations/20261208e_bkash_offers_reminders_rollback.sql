-- Rollback of 20261208e_bkash_offers_reminders.sql: bKash payments full price again, no reminder emails.
-- The new payments columns (offer_id, discount_months, discount_minor) are kept: they only hold history.
do $$ begin if exists (select 1 from cron.job where jobname = 'kestrel-billing-reminders') then perform cron.unschedule('kestrel-billing-reminders'); end if; end $$;
drop function if exists public.billing_reminder_sent(text, uuid, timestamptz, text, text);
drop function if exists public.billing_reminders_due(text);
drop table if exists public.billing_reminders;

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
drop function if exists public.bkash_offer_cut(json, uuid, plan_prices);

create or replace function public.offer_live(o offers, t uuid default null) returns boolean
language sql stable security definer set search_path = public as $$
  select o.active and (o.starts_at is null or o.starts_at <= now()) and (o.ends_at is null or o.ends_at > now())
    and (o.max_uses is null or o.kind = 'creators'
      or (select count(*) from teams x where x.offer_code = o.code and x.id is distinct from t
          and x.billing_status in ('active', 'on_trial', 'past_due') and x.paid_until > now()) < o.max_uses);
$$;
revoke all on function public.offer_live(offers, uuid) from public, anon, authenticated;

create or replace function public.checkout_offer(plan text) returns json
language plpgsql security definer set search_path = public as $$
declare
  t uuid := (select team_id from members where user_id = auth.uid() and role = 'owner' order by joined_at limit 1);
  v text; o offers; taken integer;
begin
  if t is null or t is distinct from public.my_team_id(true) then return null; end if;
  v := public.checkout_discount(checkout_offer.plan);
  if v is null then return null; end if;
  if exists (select 1 from creators c where c.code = v) then
    select * into o from offers x where x.kind = 'creators' and public.offer_live(x)
      and (cardinality(x.plans) = 0 or checkout_offer.plan = any(x.plans)) limit 1;
  else
    select * into o from offers x where x.code = v and x.kind <> 'creators' limit 1;
    if o.id is not null and o.max_uses is not null then
      select count(*) into taken from teams x where x.offer_code = o.code and x.id <> t and (
        (x.billing_status in ('active', 'on_trial', 'past_due') and x.paid_until > now())
        or exists (select 1 from payments p where p.team_id = x.id and p.provider = 'paddle' and p.status = 'pending'
                   and p.created_at > now() - interval '30 minutes'));
      if taken >= o.max_uses then return null; end if;
    end if;
  end if;
  if o.id is null then return null; end if;
  return json_build_object('id', o.id, 'name', o.name, 'amount_type', o.amount_type, 'amount', o.amount,
    'duration', o.duration, 'months', o.months);
end $$;
revoke all on function public.checkout_offer(text) from public, anon;
grant execute on function public.checkout_offer(text) to authenticated;

create or replace function public.offers_admin() returns json
language sql stable security definer set search_path = public as $$
  select case when not coalesce(public.is_admin(), false) then null else json_build_object(
    'offers', coalesce((select json_agg(json_build_object('id', o.id, 'name', o.name, 'code', o.code, 'kind', o.kind, 'amount_type', o.amount_type,
        'amount', o.amount, 'duration', o.duration, 'months', o.months, 'plans', o.plans, 'starts_at', o.starts_at, 'ends_at', o.ends_at,
        'max_uses', o.max_uses, 'active', o.active, 'live', public.offer_live(o), 'created_at', o.created_at,
        'uses', (select count(*) from teams t where o.code is not null and t.offer_code = o.code),
        'paying', (select count(*) from teams t where o.code is not null and t.offer_code = o.code and t.billing_status in ('active', 'on_trial', 'past_due') and t.paid_until > now()))
      order by (o.kind = 'creators') desc, o.created_at desc) from offers o), '[]'::json),
    'creators', coalesce((select json_agg(json_build_object('id', c.id, 'name', c.name, 'code', c.code, 'status', c.status) order by c.created_at) from creators c), '[]'::json)) end;
$$;

notify pgrst, 'reload schema';
