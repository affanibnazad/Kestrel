-- 088_admin_mfa.sql
-- Job 5: Two-step sign-in (Supabase Auth TOTP MFA) for Kestrel platform admins.
-- Off by default (require_mfa = false). When on, public.is_admin() also requires aal2.
-- Safe to run more than once. Rollback: 088_admin_mfa_rollback.sql.
--
-- Emergency kill switch if an admin loses their authenticator device:
--   update public.admin_security set require_mfa = false, updated_at = now() where id;

begin;

-- 1. Single-row admin security setting. Never readable/writable directly by anon/authenticated.
create table if not exists public.admin_security (
  id          boolean primary key default true check (id),
  require_mfa boolean not null default false,
  updated_at  timestamptz not null default now(),
  updated_by  uuid references auth.users (id) on delete set null
);

alter table public.admin_security enable row level security;
revoke all on public.admin_security from public, anon, authenticated;

insert into public.admin_security (id, require_mfa)
values (true, false)
on conflict (id) do nothing;

-- 2. Signed-in callers can check whether admin 2-step sign-in is required.
create or replace function public.admin_mfa_required()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((select require_mfa from public.admin_security where id), false);
$$;

revoke all on function public.admin_mfa_required() from public, anon;
grant execute on function public.admin_mfa_required() to authenticated;

-- 3. is_admin_account(): "is this user in admins", with no two-step check. The app uses it
--    only to decide whether to show the two-step code screen. It grants no access itself.
create or replace function public.is_admin_account()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.admins where user_id = auth.uid());
$$;

revoke all on function public.is_admin_account() from public, anon;
grant execute on function public.is_admin_account() to authenticated;

-- 4. is_admin() now also needs a verified code (aal2) when require_mfa is on. Every admin
--    RPC and policy checks is_admin(), so this one change covers direct database calls too,
--    not only the app screens. With require_mfa off it behaves exactly as in 009.
--    Approved on the project decision card, 2026-11-30.
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.admins where user_id = auth.uid())
     and (
       not coalesce((select require_mfa from public.admin_security where id), false)
       or coalesce(auth.jwt() ->> 'aal', '') = 'aal2'
     );
$$;

revoke all on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;

-- 5. Only Kestrel admins can change require_mfa, and turning it ON requires an aal2 session
--    so an admin cannot lock themselves (or other admins) out before verifying TOTP.
create or replace function public.set_admin_mfa_required(on_flag boolean)
returns boolean
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_on  boolean := coalesce(on_flag, false);
  v_aal text := nullif(trim(coalesce(auth.jwt() ->> 'aal', '')), '');
begin
  if not coalesce(public.is_admin_account(), false) then
    raise exception 'Only Kestrel admins can change admin two-step settings';
  end if;

  if v_on and v_aal is distinct from 'aal2' then
    raise exception 'Verify your 6-digit authenticator code before turning on two-step sign-in';
  end if;

  -- Turning it OFF while it is ON also needs aal2. Otherwise someone with only an admin's
  -- password could switch the requirement off and walk past it. A lost authenticator is
  -- handled by the SQL kill switch at the top of this file, not by this function.
  if not v_on and coalesce((select require_mfa from public.admin_security where id), false)
     and v_aal is distinct from 'aal2' then
    raise exception 'Verify your 6-digit authenticator code before turning off two-step sign-in';
  end if;

  insert into public.admin_security (id, require_mfa, updated_at, updated_by)
  values (true, v_on, now(), auth.uid())
  on conflict (id) do update
    set require_mfa = excluded.require_mfa,
        updated_at  = now(),
        updated_by  = auth.uid();

  return v_on;
end;
$$;

revoke all on function public.set_admin_mfa_required(boolean) from public, anon;
grant execute on function public.set_admin_mfa_required(boolean) to authenticated;

notify pgrst, 'reload schema';

commit;

-- ============================================================================
-- Verification SQL checks (run in rolled-back transaction after applying 088):
--
-- 1. Non-admin cannot call set_admin_mfa_required:
--    begin;
--    set local role authenticated;
--    select set_config('request.jwt.claims', '{"sub":"<non-admin-uuid>","role":"authenticated","aal":"aal2"}', true);
--    select public.set_admin_mfa_required(true);
--    -- Expect ERROR: Only Kestrel admins can change admin two-step settings
--    rollback;
--
-- 2. Turning require_mfa ON from an aal1 session fails:
--    begin;
--    set local role authenticated;
--    select set_config('request.jwt.claims', '{"sub":"<admin-uuid>","role":"authenticated","aal":"aal1"}', true);
--    select public.set_admin_mfa_required(true);
--    -- Expect ERROR: Verify your 6-digit authenticator code before turning on two-step sign-in
--    rollback;
--
-- 3. Turning require_mfa ON from an aal2 session succeeds:
--    begin;
--    set local role authenticated;
--    select set_config('request.jwt.claims', '{"sub":"<admin-uuid>","role":"authenticated","aal":"aal2"}', true);
--    select public.set_admin_mfa_required(true);
--    select public.admin_mfa_required(); -- returns true
--    rollback;
--
-- 4. With require_mfa ON, turning it OFF from an aal1 session fails:
--    begin;
--    update public.admin_security set require_mfa = true where id;
--    set local role authenticated;
--    select set_config('request.jwt.claims', '{"sub":"<admin-uuid>","role":"authenticated","aal":"aal1"}', true);
--    select public.set_admin_mfa_required(false);
--    -- Expect ERROR: Verify your 6-digit authenticator code before turning off two-step sign-in
--    rollback;
-- ============================================================================
