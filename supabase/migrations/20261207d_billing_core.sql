-- 20261207d_billing_core.sql
-- New payment system (Affan chose "Paddle + bKash", 7 Dec 2026). Lemon Squeezy stops taking payments on 31 Mar 2027.
--
-- Kestrel now keeps its own record of prices, subscriptions and payments. Paddle (cards, USD) and bKash (BDT) only move
-- money. sync_team_billing() turns those records into teams.plan / paid_until / billing_status, which team_active() (008)
-- and every feature gate already read, so nothing else in Kestrel changes.
--
-- Additive only: Lemon Squeezy (billing_plans, ls_webhook, ls_commission, lemon_*) keeps working until a later
-- migration removes it.
-- Secrets (Paddle API key, Paddle webhook secret, bKash credentials) live in Supabase Vault. Admins paste them in
-- Owner -> Payments; only the server can read them, through billing_config(server_secret).

-- ---------- 1. settings (one row)
create table if not exists public.billing_settings (
  id                     boolean primary key default true check (id),
  paddle_env             text not null default 'sandbox' check (paddle_env in ('sandbox', 'live')),
  paddle_api_secret_id   uuid,
  paddle_api_last4       text check (paddle_api_last4 is null or length(paddle_api_last4) <= 8),
  paddle_hook_secret_id  uuid,
  paddle_hook_last4      text check (paddle_hook_last4 is null or length(paddle_hook_last4) <= 8),
  paddle_client_token    text check (paddle_client_token is null or paddle_client_token ~ '^(test|live)_[A-Za-z0-9]{8,100}$'),
  bkash_env              text not null default 'sandbox' check (bkash_env in ('sandbox', 'live')),
  bkash_secret_id        uuid,            -- Vault: JSON {app_key, app_secret, username, password}
  bkash_last4            text check (bkash_last4 is null or length(bkash_last4) <= 8),
  updated_at             timestamptz,
  updated_by             uuid references auth.users (id) on delete set null
);
alter table public.billing_settings enable row level security;
revoke all on public.billing_settings from anon, authenticated;
insert into public.billing_settings (id) values (true) on conflict (id) do nothing;

-- ---------- 2. prices: plan x provider x months. Amounts in the smallest unit (US cents, or poisha for BDT).
-- usd_cents = what the price is worth in US cents, for creator commission and reports.
create table if not exists public.plan_prices (
  plan            text not null check (plan in ('starter', 'pro', 'agency')),
  provider        text not null check (provider in ('paddle', 'bkash')),
  months          integer not null check (months in (1, 3, 12)),
  currency        text not null check (currency in ('USD', 'BDT')),
  amount_minor    integer not null check (amount_minor > 0),
  usd_cents       integer not null check (usd_cents > 0),
  paddle_price_id text check (paddle_price_id is null or paddle_price_id ~ '^pri_[a-z0-9]{10,60}$'),
  active          boolean not null default true,
  updated_at      timestamptz not null default now(),
  primary key (plan, provider, months),
  check ((provider = 'paddle') = (currency = 'USD')),
  check (provider = 'bkash' or months = 1)
);
alter table public.plan_prices enable row level security;
revoke all on public.plan_prices from anon, authenticated;

-- Prices set by Affan: USD on 12 Nov 2026. BDT = proposal of 7 Dec 2026 (change in Owner -> Payments).
-- Paddle price ids stay empty until Affan creates the three prices in Paddle and pastes their ids.
insert into public.plan_prices (plan, provider, months, currency, amount_minor, usd_cents) values
  ('starter', 'paddle', 1, 'USD', 900, 900),
  ('pro', 'paddle', 1, 'USD', 1900, 1900),
  ('agency', 'paddle', 1, 'USD', 4900, 4900),
  ('starter', 'bkash', 1, 'BDT', 99900, 819), ('starter', 'bkash', 3, 'BDT', 289900, 2376), ('starter', 'bkash', 12, 'BDT', 999000, 8189),
  ('pro', 'bkash', 1, 'BDT', 199900, 1639), ('pro', 'bkash', 3, 'BDT', 579900, 4753), ('pro', 'bkash', 12, 'BDT', 1999000, 16385),
  ('agency', 'bkash', 1, 'BDT', 499900, 4098), ('agency', 'bkash', 3, 'BDT', 1449900, 11884), ('agency', 'bkash', 12, 'BDT', 4999000, 40975)
on conflict (plan, provider, months) do nothing;

-- ---------- 3. subscriptions: one current one per team (a new provider replaces the old row's provider fields)
create table if not exists public.subscriptions (
  team_id            uuid primary key references public.teams (id) on delete cascade,
  provider           text not null check (provider in ('paddle', 'bkash')),
  plan               text not null check (plan in ('starter', 'pro', 'agency')),
  status             text not null check (status in ('active', 'past_due', 'cancelled', 'expired', 'paused')),
  current_period_end timestamptz,
  cancel_at          timestamptz,
  provider_sub_id    text,               -- Paddle sub_...; null for bKash
  provider_customer  text,               -- Paddle ctm_...
  last_event_at      timestamptz,        -- newest provider event applied, so an older one arriving late is ignored
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);
create unique index if not exists subscriptions_provider_sub on public.subscriptions (provider, provider_sub_id) where provider_sub_id is not null;
alter table public.subscriptions enable row level security;
revoke all on public.subscriptions from anon, authenticated;

-- ---------- 4. payments: every checkout started, paid, failed or refunded
create table if not exists public.payments (
  id             uuid primary key default gen_random_uuid(),
  team_id        uuid not null references public.teams (id) on delete cascade,
  started_by     uuid references auth.users (id) on delete set null,
  provider       text not null check (provider in ('paddle', 'bkash')),
  plan           text not null check (plan in ('starter', 'pro', 'agency')),
  months         integer not null check (months in (1, 3, 12)),
  currency       text not null check (currency in ('USD', 'BDT')),
  amount_minor   integer not null check (amount_minor >= 0),
  tax_minor      integer not null default 0 check (tax_minor >= 0),
  usd_cents      integer,                -- worth in US cents before tax (commission base); null if unknown
  status         text not null default 'pending' check (status in ('pending', 'paid', 'failed', 'cancelled', 'refunded')),
  provider_ref   text,                   -- Paddle txn_..., bKash paymentID
  provider_trx   text,                   -- bKash trxID (the customer's receipt number)
  period_start   timestamptz,
  period_end     timestamptz,
  test_mode      boolean not null default false,
  created_at     timestamptz not null default now(),
  paid_at        timestamptz,
  refunded_at    timestamptz
);
create unique index if not exists payments_provider_ref on public.payments (provider, provider_ref) where provider_ref is not null;
create index if not exists payments_team on public.payments (team_id, created_at desc);
alter table public.payments enable row level security;
revoke all on public.payments from anon, authenticated;

-- ---------- 5. every provider message, kept once (a repeated webhook never pays twice)
create table if not exists public.billing_events (
  provider    text not null check (provider in ('paddle', 'bkash')),
  event_id    text not null check (length(event_id) between 1 and 120),
  event_type  text not null,
  received_at timestamptz not null default now(),
  result      text,
  payload     jsonb not null,
  primary key (provider, event_id)
);
alter table public.billing_events enable row level security;
revoke all on public.billing_events from anon, authenticated;

-- ---------- 6. the team follows its subscription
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

-- Creator commission for one paid payment (same rules as ls_commission in 040/041, on Kestrel's own payments).
create or replace function public.billing_commission(p payments) returns text
language plpgsql security definer set search_path = public as $$
declare r referrals; c creators;
begin
  if p.usd_cents is null or p.usd_cents <= 0 then return 'no usd value'; end if;
  select * into r from referrals where team_id = p.team_id for update;
  if r.id is null then return 'no creator'; end if;
  if r.status = 'blocked' then return 'blocked referral'; end if;
  select * into c from creators where id = r.creator_id;
  if c.status = 'ended' then return 'creator ended'; end if;
  if r.first_paid_at is not null and now() > r.first_paid_at + make_interval(months => c.months) then return 'commission period over'; end if;
  insert into commissions (referral_id, creator_id, invoice_id, paid_cents, commission_cents, rate, test_mode)
  values (r.id, c.id, p.provider || ':' || p.id::text, p.usd_cents, round(p.usd_cents * c.rate / 100.0)::integer, c.rate, p.test_mode)
  on conflict (invoice_id) do nothing;
  update referrals set first_paid_at = coalesce(first_paid_at, now()) where id = r.id;
  return 'commission recorded';
end $$;
revoke all on function public.billing_commission(payments) from public, anon, authenticated;

create or replace function public.billing_reverse_commission(p payments) returns void
language sql security definer set search_path = public as $$
  update commissions set status = case when status = 'paid' then 'clawback' else 'reversed' end, reversed_at = now()
  where invoice_id = p.provider || ':' || p.id::text and status in ('pending', 'paid');
$$;
revoke all on function public.billing_reverse_commission(payments) from public, anon, authenticated;

-- ---------- 7. public prices (pricing page and Plan page)
create or replace function public.billing_prices() returns json
language sql stable security definer set search_path = public as $$
  select json_build_object(
    'prices', coalesce((select json_agg(json_build_object('plan', p.plan, 'provider', p.provider, 'months', p.months, 'currency', p.currency,
        'amount_minor', p.amount_minor) order by p.provider, p.plan, p.months)
      from plan_prices p where p.active and (p.provider <> 'paddle' or p.paddle_price_id is not null)), '[]'::json),
    'paddle_ready', exists (select 1 from billing_settings s where s.paddle_api_secret_id is not null and s.paddle_hook_secret_id is not null and s.paddle_client_token is not null),
    'bkash_ready', exists (select 1 from billing_settings s where s.bkash_secret_id is not null));
$$;
revoke all on function public.billing_prices() from public;
grant execute on function public.billing_prices() to anon, authenticated;

-- ---------- 8. the owner's own billing (Plan page): subscription and the last 24 payments
create or replace function public.my_billing() returns json
language plpgsql stable security definer set search_path = public as $$
declare t uuid;
begin
  select team_id into t from members where user_id = auth.uid() and role = 'owner' order by joined_at limit 1;
  if t is null then return null; end if;
  return json_build_object(
    'subscription', (select json_build_object('provider', s.provider, 'plan', s.plan, 'status', s.status,
       'current_period_end', s.current_period_end, 'cancel_at', s.cancel_at) from subscriptions s where s.team_id = t),
    'payments', coalesce((select json_agg(json_build_object('id', p.id, 'provider', p.provider, 'plan', p.plan, 'months', p.months,
       'currency', p.currency, 'amount_minor', p.amount_minor, 'status', p.status, 'receipt', p.provider_trx,
       'period_end', p.period_end, 'created_at', p.created_at, 'paid_at', p.paid_at) order by p.created_at desc)
     from (select * from payments where team_id = t and status <> 'pending' order by created_at desc limit 24) p), '[]'::json));
end $$;
revoke all on function public.my_billing() from public, anon;
grant execute on function public.my_billing() to authenticated;

-- The owner's Paddle customer and subscription ids, for the "Manage billing" link (/api/billing/portal).
create or replace function public.my_billing_portal_ids() returns json
language sql stable security definer set search_path = public as $$
  select json_build_object('customer', s.provider_customer, 'sub', s.provider_sub_id)
  from members m join subscriptions s on s.team_id = m.team_id and s.provider = 'paddle'
  where m.user_id = auth.uid() and m.role = 'owner' order by m.joined_at limit 1;
$$;
revoke all on function public.my_billing_portal_ids() from public, anon;
grant execute on function public.my_billing_portal_ids() to authenticated;

-- ---------- 9. start a checkout (team owner only). Returns what the server needs to open the provider's checkout.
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

-- The server attaches the provider's id (Paddle txn_..., bKash paymentID) to the pending payment.
create or replace function public.billing_attach(server_secret text, p_payment uuid, p_ref text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.mail_server_ok(server_secret) then raise exception 'Not allowed'; end if;
  update payments set provider_ref = p_ref where id = p_payment and status = 'pending' and provider_ref is null;
end $$;
revoke all on function public.billing_attach(text, uuid, text) from public, anon, authenticated;
grant execute on function public.billing_attach(text, uuid, text) to anon, authenticated;

-- ---------- 10. server-only: the decrypted provider keys
create or replace function public.billing_config(server_secret text) returns json
language plpgsql stable security definer set search_path = public, vault as $$
declare s billing_settings; pk text; hk text; bk text;
begin
  if not public.mail_server_ok(server_secret) then raise exception 'Not allowed'; end if;
  select * into s from billing_settings where id;
  if s.paddle_api_secret_id is not null then select decrypted_secret into pk from vault.decrypted_secrets where id = s.paddle_api_secret_id; end if;
  if s.paddle_hook_secret_id is not null then select decrypted_secret into hk from vault.decrypted_secrets where id = s.paddle_hook_secret_id; end if;
  if s.bkash_secret_id is not null then select decrypted_secret into bk from vault.decrypted_secrets where id = s.bkash_secret_id; end if;
  return json_build_object('paddle_env', s.paddle_env, 'paddle_api_key', pk, 'paddle_webhook_secret', hk,
    'paddle_client_token', s.paddle_client_token, 'bkash_env', s.bkash_env, 'bkash', case when bk is null then null else bk::json end);
end $$;
revoke all on function public.billing_config(text) from public, anon, authenticated;
grant execute on function public.billing_config(text) to anon, authenticated;

-- The Paddle client-side token is public (it only opens checkouts); the /pay page reads it with the environment.
create or replace function public.paddle_public() returns json
language sql stable security definer set search_path = public as $$
  select json_build_object('env', paddle_env, 'token', paddle_client_token) from billing_settings where id;
$$;
revoke all on function public.paddle_public() from public;
grant execute on function public.paddle_public() to anon, authenticated;

-- ---------- 11. Paddle webhook. The website passes the raw body and the Paddle-Signature parts; the database checks the
-- HMAC with the secret in Vault (signed text = ts || ':' || body), so the website never holds the webhook secret.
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

-- ---------- 12. admin: Owner -> Payments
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

-- Save a key. which: paddle_api | paddle_hook | paddle_client | bkash (value = JSON with app_key, app_secret, username, password).
create or replace function public.set_billing_key(which text, value text) returns void
language plpgsql security definer set search_path = public, vault as $$
declare v text := trim(coalesce(value, '')); s billing_settings; j jsonb; old uuid; newid uuid;
begin
  if not coalesce(public.is_admin(), false) then raise exception 'Only Kestrel admins can change payment keys'; end if;
  select * into s from billing_settings where id for update;
  if which = 'paddle_client' then
    if v <> '' and v !~ '^(test|live)_[A-Za-z0-9]{8,100}$' then raise exception 'A Paddle client-side token starts with test_ or live_.'; end if;
    update billing_settings set paddle_client_token = nullif(v, ''), updated_at = now(), updated_by = auth.uid() where id;
  elsif which in ('paddle_api', 'paddle_hook') then
    if v <> '' and (length(v) < 20 or length(v) > 400 or v ~ '\s') then raise exception 'That does not look like a Paddle key.'; end if;
    if which = 'paddle_api' and v <> '' and v !~ '^pdl_(sdbx|live)_apikey_' then raise exception 'A Paddle API key starts with pdl_sdbx_apikey_ or pdl_live_apikey_.'; end if;
    if which = 'paddle_hook' and v <> '' and v !~ '^pdl_ntfset_' then raise exception 'A Paddle webhook secret starts with pdl_ntfset_.'; end if;
    old := case which when 'paddle_api' then s.paddle_api_secret_id else s.paddle_hook_secret_id end;
    if v = '' then
      if old is not null then delete from vault.secrets where id = old; end if;
      newid := null;
    elsif old is not null then perform vault.update_secret(old, v); newid := old;
    else newid := vault.create_secret(v, 'kestrel:' || which || ':' || gen_random_uuid(), 'Kestrel ' || which);
    end if;
    if which = 'paddle_api' then
      update billing_settings set paddle_api_secret_id = newid, paddle_api_last4 = case when v = '' then null else right(v, 4) end,
        paddle_env = case when v like 'pdl_live_%' then 'live' when v like 'pdl_sdbx_%' then 'sandbox' else paddle_env end,
        updated_at = now(), updated_by = auth.uid() where id;
    else
      update billing_settings set paddle_hook_secret_id = newid, paddle_hook_last4 = case when v = '' then null else right(v, 4) end,
        updated_at = now(), updated_by = auth.uid() where id;
    end if;
  elsif which = 'bkash' then
    if v <> '' then
      begin j := v::jsonb; exception when others then raise exception 'bKash details must be app key, app secret, username and password.'; end;
      if coalesce(j ->> 'app_key', '') = '' or coalesce(j ->> 'app_secret', '') = '' or coalesce(j ->> 'username', '') = '' or coalesce(j ->> 'password', '') = '' then
        raise exception 'Fill in all four bKash fields: app key, app secret, username and password.';
      end if;
      if j ->> 'env' not in ('sandbox', 'live') then raise exception 'Choose sandbox or live for bKash.'; end if;
    end if;
    old := s.bkash_secret_id;
    if v = '' then
      if old is not null then delete from vault.secrets where id = old; end if;
      update billing_settings set bkash_secret_id = null, bkash_last4 = null, updated_at = now(), updated_by = auth.uid() where id;
    else
      if old is not null then perform vault.update_secret(old, v); newid := old;
      else newid := vault.create_secret(v, 'kestrel:bkash:' || gen_random_uuid(), 'Kestrel bKash merchant'); end if;
      update billing_settings set bkash_secret_id = newid, bkash_last4 = right(j ->> 'app_key', 4), bkash_env = j ->> 'env',
        updated_at = now(), updated_by = auth.uid() where id;
    end if;
  else raise exception 'Unknown key';
  end if;
  insert into owner_key_audit (actor, key_name, action, ok, note)
  values (auth.uid(), 'Payments: ' || which, case when v = '' then 'remove' else 'set' end, true,
          case when v = '' then 'Removed' when which = 'paddle_client' then 'Saved token' else 'Saved' end);
end $$;
revoke all on function public.set_billing_key(text, text) from public, anon;
grant execute on function public.set_billing_key(text, text) to authenticated;

-- Change one price row.
create or replace function public.set_plan_price(p_plan text, p_provider text, p_months integer, p_amount_minor integer,
  p_usd_cents integer, p_paddle_price_id text, p_active boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not coalesce(public.is_admin(), false) then raise exception 'Only Kestrel admins can change prices'; end if;
  if p_amount_minor is null or p_amount_minor <= 0 or p_amount_minor > 100000000 then raise exception 'Enter a price above zero.'; end if;
  update plan_prices set amount_minor = p_amount_minor,
    usd_cents = case when p_provider = 'paddle' then p_amount_minor else coalesce(nullif(p_usd_cents, 0), usd_cents) end,
    paddle_price_id = case when p_provider = 'paddle' then nullif(trim(coalesce(p_paddle_price_id, '')), '') else null end,
    active = coalesce(p_active, true), updated_at = now()
  where plan = p_plan and provider = p_provider and months = p_months;
  if not found then raise exception 'No such price'; end if;
  insert into owner_key_audit (actor, key_name, action, ok, note)
  values (auth.uid(), 'Payments: price', 'set', true, p_provider || ' ' || p_plan || ' ' || p_months || 'm = ' || p_amount_minor);
end $$;
revoke all on function public.set_plan_price(text, text, integer, integer, integer, text, boolean) from public, anon;
grant execute on function public.set_plan_price(text, text, integer, integer, integer, text, boolean) to authenticated;

notify pgrst, 'reload schema';
