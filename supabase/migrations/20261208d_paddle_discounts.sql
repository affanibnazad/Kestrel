-- 20261208d_paddle_discounts.sql (needs 046_offers)
-- Offers and creator codes discount Paddle card checkouts (8 Dec 2026). Kestrel picks the team's offer
-- (checkout_discount: creator > team's code > offer for everyone) and the server adds it to the Paddle checkout as a
-- one-off discount, so nothing has to be made in Paddle first and customers cannot type it anywhere.
-- Owner → Offers no longer shows Lemon Squeezy. The old Lemon Squeezy columns and functions stay for now (dropping them
-- cannot be undone); the App stops using them.

-- The offer for a card checkout of this plan by the signed-in owner's team, or null. A code offer is checked live (dates,
-- max paying teams) and for the plan inside checkout_discount(); a creator's code uses the creator offer while it is live
-- (switched on, inside its dates) and for this plan.
-- Only for the team billing_begin() charges (the first team the person owns): if the person's first owned-or-managed
-- team is another one, no discount (it would be that other team's offer).
-- "Max teams" also counts other teams with a card checkout open in the last 30 minutes, so many checkouts opened at once
-- cannot pass the limit (Paddle has no limit for a one-off checkout discount). checkout_discount() locks the offer row
-- for this transaction, so two checkouts are counted one after the other.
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

-- Owner → Offers: offers and creators without the Lemon Squeezy fields.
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
