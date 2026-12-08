-- Rollback of 20261208d_paddle_discounts.sql: back to the 046 versions (Lemon Squeezy fields). Keeps the new columns'
-- data unless the last line is run.
drop function if exists public.checkout_paddle_discount(text);
drop function if exists public.offer_mark_paddle(uuid, text, text);
create or replace function public.offers_admin() returns json
language sql stable security definer set search_path = public as $$
  select case when not coalesce(public.is_admin(), false) then null else json_build_object(
    'offers', coalesce((select json_agg(json_build_object('id', o.id, 'name', o.name, 'code', o.code, 'kind', o.kind, 'amount_type', o.amount_type,
        'amount', o.amount, 'duration', o.duration, 'months', o.months, 'plans', o.plans, 'starts_at', o.starts_at, 'ends_at', o.ends_at,
        'max_uses', o.max_uses, 'active', o.active, 'live', public.offer_live(o), 'ls_discount_id', o.ls_discount_id, 'ls_synced_at', o.ls_synced_at,
        'ls_error', o.ls_error, 'created_at', o.created_at,
        'uses', (select count(*) from teams t where o.code is not null and t.offer_code = o.code),
        'paying', (select count(*) from teams t where o.code is not null and t.offer_code = o.code and t.billing_status in ('active', 'on_trial', 'past_due') and t.paid_until > now()))
      order by (o.kind = 'creators') desc, o.created_at desc) from offers o), '[]'::json),
    'creators', coalesce((select json_agg(json_build_object('id', c.id, 'name', c.name, 'code', c.code, 'status', c.status,
        'ls_discount_id', c.ls_discount_id, 'ls_synced_at', c.ls_synced_at, 'ls_error', c.ls_error) order by c.created_at) from creators c), '[]'::json),
    'variants', coalesce((select json_object_agg(b.plan, b.variant_id) from billing_plans b), '{}'::json),
    'lemon', (select json_build_object('has_key', s.secret_id is not null, 'last4', s.last4, 'store_id', s.store_id, 'test_mode', s.test_mode,
        'checked_at', s.checked_at, 'check_ok', s.check_ok, 'check_note', s.check_note) from lemon_settings s where s.id)) end;
$$;
create or replace function public.offer_delete(o_id uuid) returns text
language plpgsql security definer set search_path = public as $$
declare ls text;
begin
  if not coalesce(public.is_admin(), false) then raise exception 'Only Kestrel admins can change offers'; end if;
  delete from offers where id = o_id and kind <> 'creators' returning ls_discount_id into ls;
  if not found then raise exception 'Offer not found (the creator offer cannot be deleted, only changed)'; end if;
  return ls;
end $$;
-- alter table public.offers drop column if exists paddle_discount_id, drop column if exists paddle_synced_at, drop column if exists paddle_error;
