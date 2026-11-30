-- 087_admin_audit_rollback.sql
-- Reverts 087_admin_audit.sql cleanly.

begin;

revoke all on function public.owner_audit_log(integer) from public, anon, authenticated;
drop function if exists public.owner_audit_log(integer);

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
    end if;
  end loop;
end $$;

drop function if exists public.log_admin_change();

drop trigger if exists admin_actions_append_only on public.admin_actions;
drop function if exists public.prevent_admin_actions_mutation();

-- Delete audit-only 'change' rows before restoring original action check ('lock', 'unlock').
delete from public.admin_actions where action = 'change';

drop index if exists public.admin_actions_at_idx;

alter table public.admin_actions drop constraint if exists admin_actions_op_check;
alter table public.admin_actions drop constraint if exists admin_actions_action_check;
alter table public.admin_actions add constraint admin_actions_action_check check (action in ('lock', 'unlock'));

alter table public.admin_actions drop column if exists changed;
alter table public.admin_actions drop column if exists op;
alter table public.admin_actions drop column if exists target_id;
alter table public.admin_actions drop column if exists target_table;

notify pgrst, 'reload schema';

commit;
