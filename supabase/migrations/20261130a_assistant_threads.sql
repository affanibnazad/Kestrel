-- Kestrel AI conversations, saved per person, so they come back on every device (Phase 3, 30 Nov 2026).
-- One row per conversation. place_key says where it was asked: "main" (the Kestrel AI page), "page:inbox",
-- "campaign:<id>", "reply:<id>", "lead:<id>", "lead-brain". context is the place's ids (never trusted by the server:
-- /api/assistant checks every id again). msgs is the chat as the App shows it; answers carry the server's signature,
-- so a saved chat can be continued but not edited into fake answers.
-- Only the person who had the conversation can see it, and only while they are in that team.

create table if not exists public.assistant_threads (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  team_id     uuid not null default public.my_team_id(false) references public.teams (id) on delete cascade,
  place_key   text not null check (place_key ~ '^[a-z0-9:-]{1,80}$'),
  title       text not null default '' check (length(title) <= 120),
  context     jsonb not null default '{}'::jsonb check (pg_column_size(context) <= 4000),
  msgs        jsonb not null default '[]'::jsonb check (jsonb_typeof(msgs) = 'array' and pg_column_size(msgs) <= 600000),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create index if not exists assistant_threads_user_place on public.assistant_threads (user_id, place_key, updated_at desc);
create index if not exists assistant_threads_user_recent on public.assistant_threads (user_id, updated_at desc);

alter table public.assistant_threads enable row level security;
revoke all on public.assistant_threads from anon, authenticated;
grant select, insert, update, delete on public.assistant_threads to authenticated;

drop policy if exists "own threads read" on public.assistant_threads;
create policy "own threads read" on public.assistant_threads for select to authenticated
  using (user_id = auth.uid() and public.is_member(team_id));
drop policy if exists "own threads add" on public.assistant_threads;
create policy "own threads add" on public.assistant_threads for insert to authenticated
  with check (user_id = auth.uid() and public.is_member(team_id));
drop policy if exists "own threads change" on public.assistant_threads;
create policy "own threads change" on public.assistant_threads for update to authenticated
  using (user_id = auth.uid() and public.is_member(team_id))
  with check (user_id = auth.uid() and public.is_member(team_id));
drop policy if exists "own threads remove" on public.assistant_threads;
create policy "own threads remove" on public.assistant_threads for delete to authenticated
  using (user_id = auth.uid());

-- The owner and team never change after the first save; updated_at always follows the change.
create or replace function public.assistant_threads_touch() returns trigger
language plpgsql set search_path = public as $$
begin
  new.user_id := old.user_id;
  new.team_id := old.team_id;
  new.created_at := old.created_at;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists assistant_threads_touch on public.assistant_threads;
create trigger assistant_threads_touch before update on public.assistant_threads
  for each row execute function public.assistant_threads_touch();

-- At most 300 conversations per person: the oldest go first.
create or replace function public.assistant_threads_cap() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  delete from assistant_threads t where t.user_id = new.user_id and t.id in (
    select x.id from assistant_threads x where x.user_id = new.user_id order by x.updated_at desc offset 300);
  return null;
end $$;
revoke all on function public.assistant_threads_cap() from public, anon, authenticated;
drop trigger if exists assistant_threads_cap on public.assistant_threads;
create trigger assistant_threads_cap after insert on public.assistant_threads
  for each row execute function public.assistant_threads_cap();

notify pgrst, 'reload schema';
