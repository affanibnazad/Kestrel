-- 20261208d_paddle_discounts.sql (needs 046_offers and 20261207d_billing_core)
-- Offers and creator codes discount Paddle card checkouts (8 Dec 2026). Each offer, the creator offer too, gets one
-- Paddle discount, made by Kestrel's server (Owner → Offers). The discount has no code and cannot be typed in Paddle's
-- checkout: Kestrel picks it (checkout_discount: creator > team's code > offer for everyone) and passes its id.
-- The old Lemon Squeezy columns and functions stay for now (dropping them cannot be undone); the App stops using them.

alter table public.offers add column if not exists paddle_discount_id text
  check (paddle_discount_id is null or paddle_discount_id ~ '^dsc_[a-z0-9]{10,60}$');
alter table public.offers add column if not exists paddle_synced_at timestamptz;
alter table public.offers add column if not exists paddle_error text check (paddle_error is null or length(paddle_error) <= 300);

-- Owner → Offers: offers with their Paddle state, creators, and each plan's monthly Paddle price id (for "only these plans").
create or replace function public.offers_admin() returns json
language sql stable security definer set search_path = public as $$
  select case when not coalesce(public.is_admin(), false) then null else json_build_object(
    'offers', coalesce((select json_agg(json_build_object('id', o.id, 'name', o.name, 'code', o.code, 'kind', o.kind, 'amount_type', o.amount_type,
        'amount', o.amount, 'duration', o.duration, 'months', o.months, 'plans', o.plans, 'starts_at', o.starts_at, 'ends_at', o.ends_at,
        'max_uses', o.max_uses, 'active', o.active, 'live', public.offer_live(o), 'paddle_discount_id', o.paddle_discount_id,
        'paddle_synced_at', o.paddle_synced_at, 'paddle_error', o.paddle_error, 'created_at', o.created_at,
        'uses', (select count(*) from teams t where o.code is not null and t.offer_code = o.code),
        'paying', (select count(*) from teams t where o.code is not null and t.offer_code = o.code and t.billing_status in ('active', 'on_trial', 'past_due') and t.paid_until > now()))
      order by (o.kind = 'creators') desc, o.created_at desc) from offers o), '[]'::json),
    'creators', coalesce((select json_agg(json_build_object('id', c.id, 'name', c.name, 'code', c.code, 'status', c.status) order by c.created_at) from creators c), '[]'::json),
    'prices', coalesce((select json_object_agg(p.plan, p.paddle_price_id) from plan_prices p
        where p.provider = 'paddle' and p.months = 1 and p.paddle_price_id is not null), '{}'::json)) end;
$$;

-- Deleting an offer gives back its Paddle discount id, so the server can archive it in Paddle.
create or replace function public.offer_delete(o_id uuid) returns text
language plpgsql security definer set search_path = public as $$
declare d text;
begin
  if not coalesce(public.is_admin(), false) then raise exception 'Only Kestrel admins can change offers'; end if;
  delete from offers where id = o_id and kind <> 'creators' returning paddle_discount_id into d;
  if not found then raise exception 'Offer not found (the creator offer cannot be deleted, only changed)'; end if;
  return d;
end $$;

-- After Kestrel's server made, changed or archived (or failed to) the offer's discount in Paddle. An empty dsc keeps the
-- id already saved (an archived discount is changed back to active next time, never made twice).
create or replace function public.offer_mark_paddle(o_id uuid, dsc text, err text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not coalesce(public.is_admin(), false) then raise exception 'Only Kestrel admins can change offers'; end if;
  if nullif(dsc, '') is not null and dsc !~ '^dsc_[a-z0-9]{10,60}$' then raise exception 'Not a Paddle discount id'; end if;
  update offers set paddle_discount_id = coalesce(nullif(dsc, ''), paddle_discount_id),
    paddle_synced_at = case when nullif(trim(coalesce(err, '')), '') is null then now() else paddle_synced_at end,
    paddle_error = left(nullif(trim(coalesce(err, '')), ''), 300) where id = o_id;
end $$;

-- The Paddle discount id for a card checkout of this plan by the signed-in owner's team, or null.
-- checkout_discount() picks the code (a code offer is already checked live there); a creator's code uses the creator
-- offer only while it is live (switched on, inside its dates) and for this plan.
create or replace function public.checkout_paddle_discount(plan text) returns text
language plpgsql security definer set search_path = public as $$
declare v text := public.checkout_discount(checkout_paddle_discount.plan); d text;
begin
  if v is null then return null; end if;
  if exists (select 1 from creators c where c.code = v) then
    select o.paddle_discount_id into d from offers o where o.kind = 'creators' and public.offer_live(o)
      and (cardinality(o.plans) = 0 or checkout_paddle_discount.plan = any(o.plans)) limit 1;
  else
    select o.paddle_discount_id into d from offers o where o.code = v and o.kind <> 'creators' limit 1;
  end if;
  return d;
end $$;

revoke all on function public.offer_mark_paddle(uuid, text, text), public.checkout_paddle_discount(text) from public, anon;
grant execute on function public.offer_mark_paddle(uuid, text, text), public.checkout_paddle_discount(text) to authenticated;
