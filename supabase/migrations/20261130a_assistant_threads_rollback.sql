-- Rollback: Kestrel AI saved conversations (20261130a). Deletes every saved conversation.
begin;
drop trigger if exists assistant_threads_cap on public.assistant_threads;
drop trigger if exists assistant_threads_touch on public.assistant_threads;
drop table if exists public.assistant_threads;
drop function if exists public.assistant_threads_cap();
drop function if exists public.assistant_threads_touch();
commit;
notify pgrst, 'reload schema';
