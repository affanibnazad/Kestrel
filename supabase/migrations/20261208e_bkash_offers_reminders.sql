-- 20261208e_bkash_offers_reminders.sql (needs 046_offers, 20261207e_billing_bkash, 20261208d_paddle_discounts, 084_cron_app_url)
-- 1. Offers and creator codes now also discount bKash payments (8 Dec 2026). billing_begin() takes the team's offer
--    (checkout_offer: creator > team's code > offer for everyone) and lowers the taka amount of the bKash payment:
--      forever           : % or $ off every month of the pack;
--      for N months      : off at most N months in all, counted over this team's paid bKash payments with this offer;
--      first payment only: off 1 month, only if no paid bKash payment of this team used this offer before.
--    A $ offer is turned into taka at the plan's own rate (amount_minor / usd_cents) and never takes more than a month's
--    share. The bKash callback checks the paid amount against payments.amount_minor, so the lower amount is the one paid.
-- 2. "Max teams" now also counts teams that paid with bKash (billing_status 'prepaid') and bKash payments started in the
--    last 30 minutes.
-- 3. Reminder emails: 7 days and 1 day before a bKash plan ends, once per period, to the team owner. A daily pg_cron
--    job (03:00 UTC = 09:00 in Bangladesh) calls /api/billing/reminders; that server asks billing_reminders_due() and
--    reports each sent email with billing_reminder_sent(). On staging cron_app_url() is null, so the job calls nothing.

-- ---------- 1. what a payment's offer was
alter table public.payments add column if not exists offer_id uuid references public.offers(id) on delete set null;
alter table public.payments add column if not exists discount_months integer not null default 0;
alter table public.payments add column if not exists discount_minor integer not null default 0;

-- ---------- 2. "paying" includes bKash teams
create or replace function public.offer_live(o offers, t uuid default null) returns boolean
language sql stable security definer set search_path = public as $$
  select o.active and (o.starts_at is null or o.starts_at <= now()) and (o.ends_at is null or o.ends_at > now())
    and (o.max_uses is null or o.kind = 'creators'
      or (select count(*) from teams x where x.offer_code = o.code and x.id is distinct from t
          and x.billing_status in ('active', 'on_trial', 'past_due', 'prepaid') and x.paid_until > now()) < o.max_uses);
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
        (x.billing_status in ('active', 'on_trial', 'past_due', 'prepaid') and x.paid_until > now())
        or exists (select 1 from payments p where p.team_id = x.id and p.status = 'pending'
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
        'paying', (select count(*) from teams t where o.code is not null and t.offer_code = o.code and t.billing_status in ('active', 'on_trial', 'past_due', 'prepaid') and t.paid_until > now()))
      order by (o.kind = 'creators') desc, o.created_at desc) from offers o), '[]'::json),
    'creators', coalesce((select json_agg(json_build_object('id', c.id, 'name', c.name, 'code', c.code, 'status', c.status) order by c.created_at) from creators c), '[]'::json)) end;
$$;

-- ---------- 3. the bKash discount of one pack: { months, minor } off the full taka amount
create or replace function public.bkash_offer_cut(o json, t uuid, pr plan_prices) returns json
language plpgsql stable security definer set search_path = public as $$
declare used integer; prior integer; d integer; per_month numeric; off numeric;
begin
  if o is null or pr.months is null or pr.months < 1 or pr.amount_minor is null or pr.amount_minor <= 0 then
    return json_build_object('months', 0, 'minor', 0);
  end if;
  select coalesce(sum(discount_months), 0), count(*) filter (where discount_months > 0) into used, prior
  from payments where team_id = t and provider = 'bkash' and status = 'paid' and offer_id = (o ->> 'id')::uuid;
  d := case o ->> 'duration'
    when 'forever' then pr.months
    when 'repeating' then greatest(0, least(pr.months, coalesce((o ->> 'months')::integer, 0) - used))
    when 'once' then case when prior = 0 then 1 else 0 end
    else 0 end;
  if d <= 0 then return json_build_object('months', 0, 'minor', 0); end if;
  per_month := pr.amount_minor::numeric / pr.months;
  if o ->> 'amount_type' = 'percent' then
    off := per_month * d * least(100, greatest(0, (o ->> 'amount')::numeric)) / 100;
  elsif o ->> 'amount_type' = 'fixed' and coalesce(pr.usd_cents, 0) > 0 then
    off := d * least(per_month, greatest(0, (o ->> 'amount')::numeric) * pr.amount_minor / pr.usd_cents);
  else
    off := 0;
  end if;
  -- bKash needs at least 1 taka (100 paisa) to be paid, and amounts in whole paisa.
  off := least(round(off), pr.amount_minor - 100);
  if off <= 0 then return json_build_object('months', 0, 'minor', 0); end if;
  return json_build_object('months', d, 'minor', off::integer);
end $$;
revoke all on function public.bkash_offer_cut(json, uuid, plan_prices) from public, anon, authenticated;

-- ---------- 4. billing_begin: a bKash payment gets the team's offer
create or replace function public.billing_begin(p_plan text, p_provider text, p_months integer) returns json
language plpgsql security definer set search_path = public, auth as $$
declare t uuid; pr plan_prices; pay_id uuid; s subscriptions; em text; recent integer; o json; cut json;
  amt integer; usd integer; cut_months integer := 0; cut_minor integer := 0;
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
  amt := pr.amount_minor; usd := pr.usd_cents;
  if pr.provider = 'bkash' then
    -- An offer must never block paying: if anything in it fails, the payment is full price.
    begin
      o := public.checkout_offer(pr.plan);
      cut := public.bkash_offer_cut(o, t, pr);
      cut_months := coalesce((cut ->> 'months')::integer, 0);
      cut_minor := coalesce((cut ->> 'minor')::integer, 0);
    exception when others then
      o := null; cut_months := 0; cut_minor := 0;
    end;
    if cut_minor > 0 then
      amt := pr.amount_minor - cut_minor;
      usd := case when pr.usd_cents is null then null else round(pr.usd_cents::numeric * amt / pr.amount_minor)::integer end;
    else
      o := null; cut_months := 0;
    end if;
  end if;
  select email into em from auth.users where id = auth.uid();
  insert into payments (team_id, started_by, provider, plan, months, currency, amount_minor, usd_cents, offer_id, discount_months, discount_minor)
  values (t, auth.uid(), pr.provider, pr.plan, pr.months, pr.currency, amt, usd, (o ->> 'id')::uuid, cut_months, cut_minor)
  returning id into pay_id;
  return json_build_object('payment_id', pay_id, 'team_id', t, 'email', em, 'plan', pr.plan, 'provider', pr.provider,
    'months', pr.months, 'currency', pr.currency, 'amount_minor', amt, 'full_minor', pr.amount_minor, 'discount_minor', cut_minor,
    'paddle_price_id', pr.paddle_price_id,
    'paddle_sub', case when s.provider = 'paddle' and s.status in ('active', 'past_due') then s.provider_sub_id end,
    'paddle_customer', case when s.provider = 'paddle' then s.provider_customer end);
end $$;
revoke all on function public.billing_begin(text, text, integer) from public, anon;
grant execute on function public.billing_begin(text, text, integer) to authenticated;

-- ---------- 5. reminder emails before a bKash plan ends
create table if not exists public.billing_reminders (
  team_id uuid not null references public.teams(id) on delete cascade,
  period_end timestamptz not null,
  kind text not null check (kind in ('7d', '1d')),
  email text,
  sent_at timestamptz not null default now(),
  primary key (team_id, period_end, kind)
);
alter table public.billing_reminders enable row level security;
revoke all on public.billing_reminders from public, anon, authenticated;

-- Teams whose bKash plan ends within 7 days and that have not had this reminder for this period yet.
-- '1d' when it ends within a day, else '7d'. The owner is the team's first owner.
create or replace function public.billing_reminders_due(server_secret text) returns json
language plpgsql stable security definer set search_path = public, auth as $$
begin
  if not public.mail_server_ok(server_secret) then raise exception 'Not allowed'; end if;
  return coalesce((select json_agg(x order by x.period_end) from (
    select s.team_id, s.plan, s.current_period_end as period_end,
      case when s.current_period_end <= now() + interval '1 day' then '1d' else '7d' end as kind,
      (select u.email from members m join auth.users u on u.id = m.user_id
       where m.team_id = s.team_id and m.role = 'owner' order by m.joined_at limit 1) as email
    from subscriptions s
    where s.provider = 'bkash' and s.status = 'active'
      and s.current_period_end > now() and s.current_period_end <= now() + interval '7 days'
  ) x where x.email is not null
    and not exists (select 1 from billing_reminders r where r.team_id = x.team_id and r.period_end = x.period_end and r.kind = x.kind)
  ), '[]'::json);
end $$;
revoke all on function public.billing_reminders_due(text) from public, anon, authenticated;
grant execute on function public.billing_reminders_due(text) to anon, authenticated;

create or replace function public.billing_reminder_sent(server_secret text, p_team uuid, p_period_end timestamptz, p_kind text, p_email text)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.mail_server_ok(server_secret) then raise exception 'Not allowed'; end if;
  insert into billing_reminders (team_id, period_end, kind, email) values (p_team, p_period_end, p_kind, p_email)
  on conflict do nothing;
end $$;
revoke all on function public.billing_reminder_sent(text, uuid, timestamptz, text, text) from public, anon, authenticated;
grant execute on function public.billing_reminder_sent(text, uuid, timestamptz, text, text) to anon, authenticated;

-- Daily at 03:00 UTC (09:00 Bangladesh). Calls nothing while cron_app_url() is null (staging).
do $$
begin
  if exists (select 1 from cron.job where jobname = 'kestrel-billing-reminders') then
    perform cron.unschedule('kestrel-billing-reminders');
  end if;
  perform cron.schedule('kestrel-billing-reminders', '0 3 * * *', $job$
    select net.http_post(
      url := public.cron_app_url() || '/api/billing/reminders',
      headers := jsonb_build_object('content-type', 'application/json',
        'x-kestrel-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'kestrel:mail-server-secret' limit 1)),
      body := '{}'::jsonb, timeout_milliseconds := 55000)
    where public.cron_app_url() is not null
      and exists (select 1 from public.subscriptions where provider = 'bkash' and status = 'active'
                  and current_period_end > now() and current_period_end <= now() + interval '7 days');
  $job$);
end $$;

notify pgrst, 'reload schema';
