-- 088_admin_mfa_rollback.sql
-- Reverts 088_admin_mfa.sql cleanly.

begin;

-- Put is_admin() back to its 009 body before admin_security goes away.
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from admins where user_id = auth.uid());
$$;
revoke all on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;

revoke all on function public.is_admin_account() from public, anon, authenticated;
drop function if exists public.is_admin_account();

revoke all on function public.set_admin_mfa_required(boolean) from public, anon, authenticated;
drop function if exists public.set_admin_mfa_required(boolean);

revoke all on function public.admin_mfa_required() from public, anon, authenticated;
drop function if exists public.admin_mfa_required();

drop table if exists public.admin_security;

notify pgrst, 'reload schema';

commit;
