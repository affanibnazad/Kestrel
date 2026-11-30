-- 087_admin_audit.sql
-- Job 3: Append-only admin audit trail on public.admin_actions.
-- Widens admin_actions for generic admin table writes, attaches public.log_admin_change()
-- to every table written by is_admin() RPCs, makes admin_actions append-only, and adds
-- public.owner_audit_log(p_limit int default 100) for admins.
-- Existing admin_lock_team / admin_unlock_team ('lock' / 'unlock') continue working unchanged.
-- Safe to run more than once. Rollback: 087_admin_audit_rollback.sql.

begin;

-- 1. Widen public.admin_actions with target metadata and changed column names only (never values).
alter table public.admin_actions add column if not exists target_table text;
alter table public.admin_actions add column if not exists target_id text;
alter table public.admin_actions add column if not exists op text;
alter table public.admin_actions add column if not exists changed text[];

do $$
declare
  c_name text;
begin
  -- Drop any existing check constraint referencing "action" so we can safely allow ('lock', 'unlock', 'change').
  for c_name in
    select conname
    from pg_constraint
    where conrelid = 'public.admin_actions'::regclass
      and contype = 'c'
      and (conname = 'admin_actions_action_check' or pg_get_constraintdef(oid) ilike '%action%')
  loop
    execute format('alter table public.admin_actions drop constraint if exists %I', c_name);
  end loop;

  alter table public.admin_actions
    add constraint admin_actions_action_check check (action in ('lock', 'unlock', 'change'));

  alter table public.admin_actions drop constraint if exists admin_actions_op_check;
  alter table public.admin_actions
    add constraint admin_actions_op_check check (op is null or op in ('insert', 'update', 'delete'));
end $$;

create index if not exists admin_actions_at_idx on public.admin_actions (at desc, id desc);

-- 2. Enforce append-only on public.admin_actions (revokes + trigger so even table-owner UPDATE/DELETE fails).
revoke all on public.admin_actions from public, anon, authenticated;
revoke update, delete, truncate on public.admin_actions from public, anon, authenticated;

create or replace function public.prevent_admin_actions_mutation()
returns trigger
language plpgsql
as $$
begin
  -- Postgres itself clears team_id / admin_id when a team or a user is deleted (on delete set null). That UPDATE
  -- must go through, or deleting any team or admin user with an audit row fails. Every other edit, and every
  -- delete, is refused. (Review of ag/admin-audit, 30 Nov 2026.)
  if TG_OP = 'UPDATE'
     and (to_jsonb(NEW) - 'team_id' - 'admin_id') = (to_jsonb(OLD) - 'team_id' - 'admin_id')
     and (NEW.team_id is null or NEW.team_id is not distinct from OLD.team_id)
     and (NEW.admin_id is null or NEW.admin_id is not distinct from OLD.admin_id) then
    return NEW;
  end if;
  raise exception 'admin_actions is append-only';
end;
$$;

drop trigger if exists admin_actions_append_only on public.admin_actions;
create trigger admin_actions_append_only
before update or delete on public.admin_actions
for each row
execute function public.prevent_admin_actions_mutation();

-- 3. Generic AFTER trigger logging only admin writes (is_admin() and auth.uid() present).
--    Records only changed column names (never column values or vault secrets).
create or replace function public.log_admin_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_op        text := lower(TG_OP);
  v_row       jsonb;
  v_old       jsonb;
  v_changed   text[];
  v_target_id text;
  v_team_id   uuid;
begin
  if not coalesce(public.is_admin(), false) or auth.uid() is null then
    return null;
  end if;

  if TG_OP = 'INSERT' then
    v_row := to_jsonb(NEW);
    select array_agg(k order by k)
    into v_changed
    from jsonb_object_keys(v_row) as k;
  elsif TG_OP = 'UPDATE' then
    v_old := to_jsonb(OLD);
    v_row := to_jsonb(NEW);
    select array_agg(k order by k)
    into v_changed
    from jsonb_object_keys(v_row) as k
    where (v_old -> k) is distinct from (v_row -> k);

    if v_changed is null or coalesce(array_length(v_changed, 1), 0) = 0 then
      return null;
    end if;
  else
    v_row := to_jsonb(OLD);
    v_changed := null;
  end if;

  v_target_id := coalesce(
    nullif(v_row ->> 'id', ''),
    nullif(v_row ->> 'code', ''),
    nullif(v_row ->> 'slot', ''),
    nullif(v_row ->> 'provider', ''),
    nullif(v_row ->> 'model', '')
  );

  if v_row ? 'team_id' and nullif(v_row ->> 'team_id', '') is not null then
    begin
      v_team_id := (v_row ->> 'team_id')::uuid;
    exception when others then
      v_team_id := null;
    end;
  end if;

  insert into public.admin_actions (
    team_id,
    admin_id,
    action,
    reason,
    target_table,
    target_id,
    op,
    changed
  ) values (
    v_team_id,
    auth.uid(),
    'change',
    null,
    TG_TABLE_NAME::text,
    v_target_id,
    v_op,
    v_changed
  );

  return null;
end;
$$;

revoke all on function public.log_admin_change() from public, anon, authenticated;

-- Attach AFTER INSERT/UPDATE/DELETE to every table written by is_admin() RPCs
-- (never touching vault.* tables, and leaving teams lock/unlock logging unchanged).
do $$
declare
  t text;
  audited_tables text[] := array[
    'access_codes',
    'access_grants',
    'ai_slots',
    'assistant_settings',
    'assistant_kestrel_keys',
    'assistant_model_names',
    'lemon_settings',
    'google_mail_settings',
    'verifier_settings',
    'offers',
    'creators',
    'commissions',
    'referrals',
    'creator_applications'
  ];
begin
  foreach t in array audited_tables loop
    if to_regclass('public.' || t) is not null then
      execute format('drop trigger if exists audit_admin_change on public.%I', t);
      execute format(
        'create trigger audit_admin_change after insert or update or delete on public.%I for each row execute function public.log_admin_change()',
        t
      );
    end if;
  end loop;
end $$;

-- 4. Admin-only read RPC for Owner -> Audit log tab.
create or replace function public.owner_audit_log(p_limit integer default 100)
returns json
language plpgsql
stable
security definer
set search_path = public, auth
as $$
declare
  v_limit integer := least(greatest(coalesce(p_limit, 100), 1), 500);
begin
  if not coalesce(public.is_admin(), false) then
    raise exception 'Only Kestrel admins can read the audit log';
  end if;

  return coalesce(
    (
      select json_agg(row_to_json(r))
      from (
        select
          a.id,
          a.at,
          a.admin_id,
          u.email as admin_email,
          a.action,
          a.reason,
          a.target_table,
          a.target_id,
          a.op,
          a.changed,
          a.team_id
        from public.admin_actions a
        left join auth.users u on u.id = a.admin_id
        order by a.at desc, a.id desc
        limit v_limit
      ) r
    ),
    '[]'::json
  );
end;
$$;

revoke all on function public.owner_audit_log(integer) from public, anon;
grant execute on function public.owner_audit_log(integer) to authenticated;

notify pgrst, 'reload schema';

commit;

-- ============================================================================
-- Verification SQL checks (run manually in a rolled-back transaction on staging):
--
-- 1. Non-admin update of a logged table writes NO row to admin_actions:
--    begin;
--    set local role authenticated;
--    select set_config('request.jwt.claim.sub', '<non-admin-user-uuid>', true);
--    -- simulate table write (or via a non-admin RPC); verify count(*) in admin_actions is unchanged.
--    rollback;
--
-- 2. Admin plan change writes ONE row with changed column names and NO values:
--    begin;
--    -- as signed-in admin (request.jwt.claim.sub = <admin-uuid>):
--    select public.admin_set_team_plan('<team-uuid>', 'pro', 30);
--    select id, action, op, target_table, target_id, changed, reason
--    from public.admin_actions
--    order by id desc limit 2;
--    -- Expect target_table='access_grants', op='insert', changed has column names only (no plan value/key).
--    rollback;
--
-- 3. Update / delete on admin_actions fails (append-only):
--    update public.admin_actions set action = 'unlock' where id = (select max(id) from public.admin_actions);
--    -- Expect ERROR: admin_actions is append-only
--    delete from public.admin_actions where id = (select max(id) from public.admin_actions);
--    -- Expect ERROR: admin_actions is append-only
-- ============================================================================
