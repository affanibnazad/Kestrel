-- 089_security_hardening_rollback.sql: puts the old grants back.
grant execute on function public.team_active(uuid) to authenticated;

grant execute on function public.handle_new_user()      to public;
grant execute on function public.integration_on_event() to public;
grant execute on function public.integration_on_stage() to public;
grant execute on function public.integration_on_reply() to public;

notify pgrst, 'reload schema';
