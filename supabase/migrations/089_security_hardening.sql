-- 089_security_hardening.sql
-- Fixes from docs/SECURITY_DEFINER_AUDIT.md (Medium items). No data changes.
--
-- 1. team_active(uuid) told ANY signed-in user whether ANY team (by id) is active or locked.
--    The App never calls it directly: only other database functions do, and they run as the owner,
--    so taking it away from signed-in users changes nothing for them.
-- 2. Four trigger functions still had the default "anyone may execute" grant. Triggers fire
--    without that grant (same pattern as campaign_check in 016), so this only closes the door.

revoke all on function public.team_active(uuid) from public, anon, authenticated;

revoke all on function public.handle_new_user()       from public, anon, authenticated;
revoke all on function public.integration_on_event()  from public, anon, authenticated;
revoke all on function public.integration_on_stage()  from public, anon, authenticated;
revoke all on function public.integration_on_reply()  from public, anon, authenticated;

notify pgrst, 'reload schema';
