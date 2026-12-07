-- 20261207c_usernames.sql
-- Usernames for password login (Affan, 7 Dec 2026): a person can type a username instead of their email on Log in.
-- The username belongs to the person (auth user), not to a team. Lowercase letters, digits, "_" and "."; 3 to 30
-- characters; starts with a letter or digit. Emails stay private: only the server (with the mail server secret) can
-- turn a username into the email Supabase needs for signInWithPassword.
-- Rollback: 20261207c_usernames_rollback.sql

begin;

create table if not exists public.usernames (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  username   text not null unique check (username ~ '^[a-z0-9][a-z0-9_.]{2,29}$' and username !~ '\.\.'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.usernames enable row level security;
revoke all on public.usernames from anon, authenticated;
grant select on public.usernames to authenticated;
drop policy if exists "person reads own username" on public.usernames;
create policy "person reads own username" on public.usernames for select to authenticated using (user_id = auth.uid());

-- Set, change or clear (empty) the signed-in person's username. Errors start with USERNAME_ so the App can explain them.
create or replace function public.set_my_username(p_username text) returns text
language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  u  text := lower(trim(coalesce(p_username, '')));
begin
  if me is null then raise exception 'USERNAME_SIGNIN: Sign in first.'; end if;
  if u = '' then
    delete from public.usernames where user_id = me;
    return null;
  end if;
  if u !~ '^[a-z0-9][a-z0-9_.]{2,29}$' or u ~ '\.\.' then
    raise exception 'USERNAME_FORMAT: Use 3 to 30 lowercase letters, numbers, "_" or ".", starting with a letter or number.';
  end if;
  if u in ('admin', 'administrator', 'root', 'kestrel', 'support', 'help', 'owner', 'system', 'api', 'null', 'undefined', 'login', 'signup', 'team') then
    raise exception 'USERNAME_TAKEN: That username is not available.';
  end if;
  if exists (select 1 from public.usernames where username = u and user_id <> me) then
    raise exception 'USERNAME_TAKEN: That username is not available.';
  end if;
  insert into public.usernames (user_id, username) values (me, u)
  on conflict (user_id) do update set username = excluded.username, updated_at = now();
  return u;
exception when unique_violation then
  raise exception 'USERNAME_TAKEN: That username is not available.';
end;
$$;
revoke all on function public.set_my_username(text) from public, anon;
grant execute on function public.set_my_username(text) to authenticated;

-- For the Log in server route only: the email behind a username, or null. Needs the mail server secret, so a browser
-- can never call it to look up someone's email.
create or replace function public.login_email_for(server_secret text, p_username text) returns text
language plpgsql stable security definer set search_path = public, vault as $$
declare e text;
begin
  if not public.mail_server_ok(server_secret) then raise exception 'Not allowed'; end if;
  select au.email into e from public.usernames un join auth.users au on au.id = un.user_id
  where un.username = lower(trim(coalesce(p_username, ''))) limit 1;
  return e;
end;
$$;
revoke all on function public.login_email_for(text, text) from public;
grant execute on function public.login_email_for(text, text) to anon, authenticated;

notify pgrst, 'reload schema';

commit;
