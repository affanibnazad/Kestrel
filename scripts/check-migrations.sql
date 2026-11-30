-- Kestrel: Read-only migration audit for migrations 075 through 088.
-- Safe to run on live or staging in Supabase SQL Editor or via:
--   node scripts/run-sql.mjs --staging --full scripts/check-migrations.sql
-- Note: There is no migration 076 in the repository (files jump from 075_ai_runs.sql to 077_ai_slots.sql).

select
  number,
  name,
  case when applied then 'yes' else 'no' end as applied,
  checked_object
from (
  values
    (1,  '075',  '075_ai_runs',                    to_regclass('public.ai_runs') is not null,                                              'table public.ai_runs'),
    (2,  '077',  '077_ai_slots',                   to_regclass('public.ai_slots') is not null,                                             'table public.ai_slots'),
    (3,  '078',  '078_ai_allowance',               to_regprocedure('public.ai_usage_this_month(uuid)') is not null,                        'function public.ai_usage_this_month(uuid)'),
    (4,  '079',  '079_lead_brain',                 to_regclass('public.ai_jobs') is not null,                                              'table public.ai_jobs'),
    (5,  '080',  '080_ai_worker_rpc',              to_regprocedure('public.ai_job_context(text,uuid,uuid,uuid,uuid)') is not null,         'function public.ai_job_context(text,uuid,uuid,uuid,uuid)'),
    (6,  '080b', '080_ai_jobs_rate_limit_retries', to_regprocedure('public.finish_ai_job(text,uuid,text,text,integer,boolean)') is not null, 'function public.finish_ai_job(text,uuid,text,text,integer,boolean)'),
    (7,  '081',  '081_admin_health_summary',       to_regprocedure('public.admin_health_ai(integer)') is not null,                         'function public.admin_health_ai(integer)'),
    (8,  '082',  '082_enqueue_ai_jobs_payload',    exists (
                                                     select 1
                                                     from pg_proc p
                                                     join pg_namespace n on n.oid = p.pronamespace
                                                     where n.nspname = 'public'
                                                       and p.proname = 'enqueue_ai_jobs'
                                                       and pg_get_function_arguments(p.oid) ilike '%p_payload%'
                                                   ),                                                                                      'function public.enqueue_ai_jobs(... p_payload ...)'),
    (9,  '083',  '083_platform_keys',              to_regclass('public.platform_settings') is not null,                                    'table public.platform_settings'),
    (10, '084',  '084_cron_app_url',               to_regprocedure('public.cron_app_url()') is not null,                                   'function public.cron_app_url()'),
    (11, '085',  '085_cancel_ai_jobs',             to_regprocedure('public.cancel_ai_jobs(uuid[])') is not null,                           'function public.cancel_ai_jobs(uuid[])'),
    (12, '086',  '086_finder_keys_for_team',       exists (
                                                     select 1
                                                     from pg_proc p
                                                     join pg_namespace n on n.oid = p.pronamespace
                                                     where n.nspname = 'public'
                                                       and p.proname = 'finder_keys_for_team'
                                                   ),                                                                                      'function public.finder_keys_for_team'),
    (13, '087',  '087_admin_audit',                to_regprocedure('public.log_admin_change()') is not null,                               'function public.log_admin_change()'),
    (14, '088',  '088_admin_mfa',                  to_regclass('public.admin_security') is not null,                                       'table public.admin_security')
) as checks(sort_order, number, name, applied, checked_object)
order by sort_order;
