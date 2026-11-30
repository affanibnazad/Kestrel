-- 088_admin_mfa_rollback.sql
-- Reverts 088_admin_mfa.sql cleanly.

begin;

revoke all on function public.set_admin_mfa_required(boolean) from public, anon, authenticated;
drop function if exists public.set_admin_mfa_required(boolean);

revoke all on function public.admin_mfa_required() from public, anon, authenticated;
drop function if exists public.admin_mfa_required();

drop table if exists public.admin_security;

notify pgrst, 'reload schema';

commit;
