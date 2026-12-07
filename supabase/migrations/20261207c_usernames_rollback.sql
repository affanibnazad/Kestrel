-- Rollback of 20261207c_usernames.sql: removes usernames (people log in with their email again).
begin;
drop function if exists public.login_email_for(text, text);
drop function if exists public.set_my_username(text);
drop table if exists public.usernames;
notify pgrst, 'reload schema';
commit;
