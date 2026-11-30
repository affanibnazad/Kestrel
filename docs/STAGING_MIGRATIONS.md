# Staging Migration Report (`xjqtgvhnbyepfinqonzm`)

> **Date:** 30 November 2026  
> **Target:** Staging Supabase project `xjqtgvhnbyepfinqonzm` (read-only checks only; `.env.staging.local`)  
> **Scope:** All `94` forward migration files on `main` (`001`–`088` and `20261123a`–`20261130a`). Migrations `076` and `086` do not exist on `main` (reason unknown); `083` and `085` sit on other branches.

## Summary

- **APPLIED:** `77`
- **MISSING:** `3` (`20261123a_campaign_deletions_integrity.sql`, `20261123b_vault_cleanup_triggers.sql`, `20261123f_service_catalog.sql`)
- **UNKNOWN:** `14` (constraints, indexes, `pg_cron` jobs, data-only updates, revoked functions, and function-body replacements that require Management API SQL access; `.supabase-token` does not exist on disk, so `node scripts/run-sql.mjs --staging scripts/check-migrations.sql` could not run directly)

## Migration Status Table

| File | Object checked | Result | Evidence / Notes |
|---|---|---|---|
| `001_accounts.sql` | `table public.teams & public.members` | **APPLIED** | table exists in schema (42501 permission denied to REST role) |
| `002_leads.sql` | `table public.leads` | **APPLIED** | HTTP 200 on SELECT * FROM leads LIMIT 0 |
| `003_signup_details.sql` | `column public.teams.website` | **APPLIED** | HTTP 200 on SELECT website FROM teams LIMIT 0 |
| `004_extension_sync.sql` | `table public.extension_keys` | **APPLIED** | table exists in schema (42501 permission denied to REST role) |
| `005_profile_keys_lists.sql` | `table public.lists` | **APPLIED** | HTTP 200 on SELECT * FROM lists LIMIT 0 |
| `006_lead_status.sql` | `column public.leads.status` | **APPLIED** | HTTP 200 on SELECT status FROM leads LIMIT 0 |
| `007_ai.sql` | `table public.offer_profiles` | **APPLIED** | HTTP 200 on SELECT * FROM offer_profiles LIMIT 0 |
| `008_billing.sql` | `table public.billing_plans` | **APPLIED** | HTTP 200 on SELECT * FROM billing_plans LIMIT 0 |
| `009_access.sql` | `function public.is_admin()` | **APPLIED** | RPC is_admin returned HTTP 200 |
| `010_owner.sql` | `column public.members.marketing_ok` | **APPLIED** | HTTP 200 on SELECT marketing_ok FROM members LIMIT 0 |
| `011_do_not_contact.sql` | `table public.do_not_contact` | **APPLIED** | HTTP 200 on SELECT * FROM do_not_contact LIMIT 0 |
| `012_rules_scoring.sql` | `table public.team_rules` | **APPLIED** | HTTP 200 on SELECT * FROM team_rules LIMIT 0 |
| `013_find_emails.sql` | `function public.source_key_for_server(text)` | **APPLIED** | RPC signature resolved (42501: permission denied for function source_key_for_server) |
| `014_mailboxes.sql` | `table public.mailboxes` | **APPLIED** | table exists in schema (42501 permission denied to REST role) |
| `015_sequences.sql` | `table public.sequences` | **APPLIED** | HTTP 200 on SELECT * FROM sequences LIMIT 0 |
| `016_campaigns.sql` | `table public.campaigns` | **APPLIED** | HTTP 200 on SELECT * FROM campaigns LIMIT 0 |
| `017_inbox.sql` | `table public.mail_replies` | **APPLIED** | HTTP 200 on SELECT * FROM mail_replies LIMIT 0 |
| `018_tracking.sql` | `column public.campaigns.track_opens` | **APPLIED** | HTTP 200 on SELECT track_opens FROM campaigns LIMIT 0 |
| `019_deliverability.sql` | `column public.mailboxes.warmup_started_at` | **APPLIED** | HTTP 200 on SELECT warmup_started_at FROM mailboxes LIMIT 0 |
| `020_unibox.sql` | `column public.campaign_leads.stage` | **APPLIED** | HTTP 200 on SELECT stage FROM campaign_leads LIMIT 0 |
| `021_assistant.sql` | `table public.assistant_usage` | **APPLIED** | HTTP 200 on SELECT * FROM assistant_usage LIMIT 0 |
| `022_connections.sql` | `function public.list_team_keys() / team_keys.checked_at` | **APPLIED** | RPC list_team_keys returned HTTP 200 |
| `023_assistant_settings.sql` | `table public.assistant_settings` | **APPLIED** | table exists in schema (42501 permission denied to REST role) |
| `024_assistant_auto_model.sql` | `constraint assistant_settings_model_check ('auto')` | **UNKNOWN** | Requires SQL pg_constraint check (.supabase-token absent) |
| `025_inbox_pro.sql` | `column public.mail_replies.ai_label` | **APPLIED** | HTTP 200 on SELECT ai_label FROM mail_replies LIMIT 0 |
| `026_sending_engine.sql` | `column public.campaigns.lead_time_zone` | **APPLIED** | HTTP 200 on SELECT lead_time_zone FROM campaigns LIMIT 0 |
| `027_assistant_any_ai.sql` | `table public.assistant_prefs` | **APPLIED** | HTTP 200 on SELECT * FROM assistant_prefs LIMIT 0 |
| `028_ab_variants.sql` | `function public.campaign_variant_stats(uuid)` | **APPLIED** | RPC campaign_variant_stats returned HTTP 200 |
| `029_warmup_service.sql` | `column public.mailboxes.warmup_service` | **APPLIED** | HTTP 200 on SELECT warmup_service FROM mailboxes LIMIT 0 |
| `030_sending_guard.sql` | `function public.is_free_mail(text)` | **APPLIED** | RPC is_free_mail returned HTTP 200 |
| `031_domain_monitor.sql` | `table public.domain_monitor` | **APPLIED** | HTTP 200 on SELECT * FROM domain_monitor LIMIT 0 |
| `032_placement.sql` | `table public.seed_inboxes` | **APPLIED** | table exists in schema (42501 permission denied to REST role) |
| `033_credential_guard.sql` | `save_mailbox/save_seed_inbox body change` | **UNKNOWN** | Function replacement without signature change; requires pg_proc SQL check |
| `034_member_photo.sql` | `column public.members.avatar` | **APPLIED** | HTTP 200 on SELECT avatar FROM members LIMIT 0 |
| `035_campaign_add_leads.sql` | `function public.campaign_add_leads(uuid, uuid[])` | **APPLIED** | RPC signature resolved (P0001: Campaign not found) |
| `036_team_seats.sql` | `function public.team_seat_limit(uuid)` | **APPLIED** | RPC signature resolved (42501: permission denied for function team_seat_limit) |
| `037_integrations.sql` | `table public.team_webhooks` | **APPLIED** | table exists in schema (42501 permission denied to REST role) |
| `038_task_steps.sql` | `table public.campaign_tasks` | **APPLIED** | HTTP 200 on SELECT * FROM campaign_tasks LIMIT 0 |
| `039_audit_fixes.sql` | `function public.email_steps_problem(jsonb)` | **APPLIED** | RPC signature resolved (42501: permission denied for function email_steps_problem) |
| `040_creators.sql` | `table public.creators` | **APPLIED** | table exists in schema (42501 permission denied to REST role) |
| `041_creator_guards.sql` | `function public.norm_email(text)` | **APPLIED** | RPC signature resolved (42501: permission denied for function norm_email) |
| `042_autopilot.sql` | `table public.autopilot` | **APPLIED** | HTTP 200 on SELECT * FROM autopilot LIMIT 0 |
| `043_no_warmup_lock.sql` | `function public.mailbox_warm(mailboxes) body change` | **UNKNOWN** | Trigger/record helper body change; requires pg_proc SQL check |
| `044_email_verify.sql` | `column public.leads.email_status` | **APPLIED** | HTTP 200 on SELECT email_status FROM leads LIMIT 0 |
| `045_verifier_settings.sql` | `table public.verifier_settings` | **APPLIED** | table exists in schema (42501 permission denied to REST role) |
| `046_offers.sql` | `table public.offers / lemon_settings` | **APPLIED** | table exists in schema (42501 permission denied to REST role) |
| `047_groq.sql` | `check constraints widened for 'groq'` | **UNKNOWN** | Constraint/body change; requires pg_constraint SQL check |
| `048_google_mail.sql` | `table public.google_mail_settings / google_mail_ready()` | **APPLIED** | RPC google_mail_ready returned HTTP 200 |
| `049_owner_team_plan.sql` | `function public.admin_overview()` | **APPLIED** | RPC admin_overview returned HTTP 200 |
| `050_usage_monitor.sql` | `function public.my_team_lock() / admin_actions` | **APPLIED** | RPC my_team_lock returned HTTP 200 |
| `051_campaign_fixes.sql` | `column public.campaigns.stopped_at` | **APPLIED** | HTTP 200 on SELECT stopped_at FROM campaigns LIMIT 0 |
| `052_delete_leads.sql` | `table public.deleted_leads` | **APPLIED** | HTTP 200 on SELECT * FROM deleted_leads LIMIT 0 |
| `053_send_order.sql` | `start_campaign(uuid, uuid[]) ordering body change` | **UNKNOWN** | Function body update without signature change; requires pg_proc SQL check |
| `054_campaign_safety.sql` | `table public.campaign_deletions` | **APPLIED** | table exists in schema (42501 permission denied to REST role) |
| `055_scheduled_answers.sql` | `table public.scheduled_answers` | **APPLIED** | table exists in schema (42501 permission denied to REST role) |
| `056_nvidia.sql` | `check constraints widened for 'nvidia'` | **UNKNOWN** | Constraint/body change; requires pg_constraint SQL check |
| `057_model_names.sql` | `table public.assistant_model_names` | **APPLIED** | table exists in schema (42501 permission denied to REST role) |
| `058_lead_results.sql` | `function public.set_lead_result(uuid, text, ...)` | **UNKNOWN** | Write RPC only; requires pg_proc SQL check without calling mutating RPC |
| `059_team_about.sql` | `table public.team_about` | **APPLIED** | HTTP 200 on SELECT * FROM team_about LIMIT 0 |
| `060_model_choices.sql` | `function public.assistant_model_choices()` | **APPLIED** | RPC assistant_model_choices returned HTTP 200 |
| `061_ai_activity.sql` | `table public.ai_activity` | **APPLIED** | HTTP 200 on SELECT * FROM ai_activity LIMIT 0 |
| `062_ai_activity_harden.sql` | `column public.ai_activity.by` | **APPLIED** | HTTP 200 on SELECT by FROM ai_activity LIMIT 0 |
| `063_bot_room.sql` | `table public.bot_messages` | **APPLIED** | HTTP 200 on SELECT * FROM bot_messages LIMIT 0 |
| `064_greeting_hi.sql` | `data update in public.sequences.steps` | **UNKNOWN** | Data-only UPDATE; requires SQL check |
| `065_leads_speed.sql` | `index public.leads_team_created` | **UNKNOWN** | Index-only DDL; requires pg_indexes SQL check |
| `066_cron_history_trim.sql` | `pg_cron job kestrel-cron-history-trim` | **UNKNOWN** | cron.job schedule; requires SQL check |
| `067_greeting_not_company.sql` | `data cleanup on leads/campaign_leads` | **UNKNOWN** | Data-only UPDATE; requires SQL check |
| `068_qc_hold.sql` | `campaign_pick / campaign_add_leads hold check` | **UNKNOWN** | Function body update; requires pg_proc SQL check |
| `069_funnel_summary.sql` | `function public.funnel_summary(uuid)` | **APPLIED** | RPC signature resolved (P0001: Not a team member) |
| `070_direct_send.sql` | `direct send RPCs (revoked by 20261123d)` | **UNKNOWN** | Revoked from authenticated in 20261123d; requires pg_proc SQL check |
| `071_team_credits.sql` | `table public.team_credits` | **APPLIED** | HTTP 200 on SELECT * FROM team_credits LIMIT 0 |
| `072_team_files.sql` | `table public.team_files` | **APPLIED** | HTTP 200 on SELECT * FROM team_files LIMIT 0 |
| `073_automations_and_outside_bots.sql` | `table public.team_automations` | **APPLIED** | HTTP 200 on SELECT * FROM team_automations LIMIT 0 |
| `074_mail_scan_failure.sql` | `column public.mailboxes.scan_failures` | **APPLIED** | HTTP 200 on SELECT scan_failures FROM mailboxes LIMIT 0 |
| `075_ai_runs.sql` | `table public.ai_runs` | **APPLIED** | HTTP 200 on SELECT * FROM ai_runs LIMIT 0 |
| `077_ai_slots.sql` | `table public.ai_slots / column ai_runs.slot` | **APPLIED** | HTTP 200 on SELECT slot FROM ai_runs LIMIT 0 |
| `078_ai_allowance.sql` | `function public.ai_usage_this_month(uuid)` | **APPLIED** | RPC signature resolved (P0001: Not allowed) |
| `079_lead_brain.sql` | `table public.ai_jobs & public.lead_brain_events` | **APPLIED** | HTTP 200 on SELECT * FROM ai_jobs LIMIT 0 |
| `080_ai_jobs_rate_limit_retries.sql` | `column public.ai_jobs.rate_limit_retries` | **APPLIED** | HTTP 200 on SELECT rate_limit_retries FROM ai_jobs LIMIT 0 |
| `080_ai_worker_rpc.sql` | `function public.ai_job_context(text,uuid,uuid,uuid,uuid)` | **APPLIED** | RPC signature resolved (P0001: Not allowed) |
| `081_admin_health_summary.sql` | `function public.admin_health_ai(integer)` | **APPLIED** | RPC admin_health_ai returned HTTP 200 |
| `082_enqueue_ai_jobs_payload.sql` | `function public.enqueue_ai_jobs(..., p_payload)` | **APPLIED** | RPC signature resolved (P0001: Not allowed) |
| `084_cron_app_url.sql` | `function public.cron_app_url() (revoked from authenticated)` | **UNKNOWN** | Revoked from authenticated; requires pg_proc SQL check |
| `087_admin_audit.sql` | `column public.admin_actions.target_table / owner_audit_log(int)` | **APPLIED** | RPC owner_audit_log returned HTTP 200 |
| `088_admin_mfa.sql` | `table public.admin_security / admin_mfa_required()` | **APPLIED** | RPC admin_mfa_required returned HTTP 200 |
| `20261123a_campaign_deletions_integrity.sql` | `table public._workstream1_baseline_metadata` | **MISSING** | PGRST205 (Could not find the table 'public._workstream1_baseline_metadata' in the schema cache) |
| `20261123b_vault_cleanup_triggers.sql` | `table public._workstream1_vault_triggers_baseline_metadata` | **MISSING** | PGRST205 (Could not find the table 'public._workstream1_vault_triggers_baseline_metadata' in the schema cache) |
| `20261123c_downloads_storage_policy.sql` | `storage.buckets 'downloads' SELECT policy` | **APPLIED** | storage.from('downloads').list returned 1 entry |
| `20261123d_live_lockdown.sql` | `REVOKE EXECUTE on public.get_team_credits()` | **APPLIED** | 42501 permission denied for function get_team_credits |
| `20261123e_grant_my_team_id.sql` | `EXECUTE grant on public.my_team_id(boolean)` | **APPLIED** | RPC my_team_id returned HTTP 200 |
| `20261123f_service_catalog.sql` | `column public.offer_profiles.service_type` | **MISSING** | column missing 42703 (column offer_profiles.service_type does not exist) |
| `20261123g_opportunity_intelligence.sql` | `column public.leads.outreach_approved` | **APPLIED** | HTTP 200 on SELECT outreach_approved FROM leads LIMIT 0 |
| `20261124a_voice.sql` | `column public.team_about.voice_notes` | **APPLIED** | HTTP 200 on SELECT voice_notes FROM team_about LIMIT 0 |
| `20261130a_assistant_threads.sql` | `table public.assistant_threads` | **APPLIED** | HTTP 200 on SELECT * FROM assistant_threads LIMIT 0 |

## Exact Probes & SQL

### 1. Read-Only PostgREST / Storage / RPC Probes Executed Against Staging (`xjqtgvhnbyepfinqonzm`)

Because `.supabase-token` was absent on disk, direct Management API SQL (`node scripts/run-sql.mjs --staging scripts/check-migrations.sql`) returned `The file .supabase-token does not exist.` Read-only checks ran via `@supabase/supabase-js` against `NEXT_PUBLIC_SUPABASE_URL` using staging test and admin credentials from `.env.staging.local`:

```sql
-- PostgREST SELECT equivalents executed via supabase.from(table).select(col).limit(0):
-- 200 OK or 42501 permission denied -> APPLIED; PGRST205 / 42703 -> MISSING.
-- Safe read-only RPCs & invalid-secret probes: PGRST202 -> MISSING; 200 / P0001 / 42501 -> APPLIED.
```

### 2. Full Read-Only `SELECT` SQL Query (`scripts/check-migrations.sql` + All `UNKNOWN` / Dated Migrations)

Once `.supabase-token` is available, run `node scripts/run-sql.mjs --staging --full <file.sql>` or run in the Staging SQL Editor:

```sql
select
  number,
  name,
  case when applied then 'yes' else 'no' end as applied,
  checked_object
from (
  values
    (1,  '024',       '024_assistant_auto_model',                exists (select 1 from pg_constraint where conname='assistant_settings_model_check' and pg_get_constraintdef(oid) ilike '%auto%'), 'constraint assistant_settings_model_check (auto)'),
    (2,  '033',       '033_credential_guard',                    exists (select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='save_mailbox' and pg_get_functiondef(p.oid) ilike '%smtp_host%'), 'function public.save_mailbox credential guard'),
    (3,  '043',       '043_no_warmup_lock',                      to_regprocedure('public.mailbox_warm(public.mailboxes)') is not null, 'function public.mailbox_warm(mailboxes)'),
    (4,  '047',       '047_groq',                                exists (select 1 from pg_constraint where conrelid='public.team_ai'::regclass and pg_get_constraintdef(oid) ilike '%groq%'), 'constraint team_ai accepts groq'),
    (5,  '053',       '053_send_order',                          exists (select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='start_campaign' and pg_get_functiondef(p.oid) ilike '%with ordinality%'), 'function public.start_campaign ordinality order'),
    (6,  '056',       '056_nvidia',                              exists (select 1 from pg_constraint where conrelid='public.team_ai'::regclass and pg_get_constraintdef(oid) ilike '%nvidia%'), 'constraint team_ai accepts nvidia'),
    (7,  '058',       '058_lead_results',                        to_regprocedure('public.set_lead_result(uuid,text,numeric,text,text)') is not null, 'function public.set_lead_result'),
    (8,  '064',       '064_greeting_hi',                         not exists (select 1 from public.sequences where steps::text like '%"Hey {{FIRST_NAME}},%'), 'no sequences with Hey greeting'),
    (9,  '065',       '065_leads_speed',                         to_regclass('public.leads_team_created') is not null, 'index public.leads_team_created'),
    (10, '066',       '066_cron_history_trim',                   exists (select 1 from cron.job where jobname='kestrel-cron-history-trim'), 'cron.job kestrel-cron-history-trim'),
    (11, '067',       '067_greeting_not_company',                to_regprocedure('public.campaign_pick(public.campaigns,uuid[])') is not null, 'post-067 company greeting check'),
    (12, '068',       '068_qc_hold',                             exists (select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='campaign_pick' and pg_get_functiondef(p.oid) ilike '%hold%'), 'function public.campaign_pick qc hold check'),
    (13, '070',       '070_direct_send',                         to_regprocedure('public.ensure_direct_campaign(uuid)') is not null, 'function public.ensure_direct_campaign(uuid)'),
    (14, '075',       '075_ai_runs',                             to_regclass('public.ai_runs') is not null, 'table public.ai_runs'),
    (15, '077',       '077_ai_slots',                            to_regclass('public.ai_slots') is not null, 'table public.ai_slots'),
    (16, '078',       '078_ai_allowance',                        to_regprocedure('public.ai_usage_this_month(uuid)') is not null, 'function public.ai_usage_this_month(uuid)'),
    (17, '079',       '079_lead_brain',                          to_regclass('public.ai_jobs') is not null, 'table public.ai_jobs'),
    (18, '080',       '080_ai_worker_rpc',                       to_regprocedure('public.ai_job_context(text,uuid,uuid,uuid,uuid)') is not null, 'function public.ai_job_context(text,uuid,uuid,uuid,uuid)'),
    (19, '080b',      '080_ai_jobs_rate_limit_retries',          to_regprocedure('public.finish_ai_job(text,uuid,text,text,integer,boolean)') is not null, 'function public.finish_ai_job(text,uuid,text,text,integer,boolean)'),
    (20, '081',       '081_admin_health_summary',                to_regprocedure('public.admin_health_ai(integer)') is not null, 'function public.admin_health_ai(integer)'),
    (21, '082',       '082_enqueue_ai_jobs_payload',             exists (select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='enqueue_ai_jobs' and pg_get_function_arguments(p.oid) ilike '%p_payload%'), 'function public.enqueue_ai_jobs(... p_payload ...)'),
    (22, '084',       '084_cron_app_url',                        to_regprocedure('public.cron_app_url()') is not null, 'function public.cron_app_url()'),
    (23, '087',       '087_admin_audit',                         to_regprocedure('public.log_admin_change()') is not null, 'function public.log_admin_change()'),
    (24, '088',       '088_admin_mfa',                           to_regclass('public.admin_security') is not null, 'table public.admin_security'),
    (25, '20261123a', '20261123a_campaign_deletions_integrity',  to_regclass('public._workstream1_baseline_metadata') is not null, 'table public._workstream1_baseline_metadata'),
    (26, '20261123b', '20261123b_vault_cleanup_triggers',        to_regclass('public._workstream1_vault_triggers_baseline_metadata') is not null, 'table public._workstream1_vault_triggers_baseline_metadata'),
    (27, '20261123c', '20261123c_downloads_storage_policy',      exists (select 1 from storage.buckets where id='downloads'), 'storage.buckets downloads'),
    (28, '20261123d', '20261123d_live_lockdown',                 not has_function_privilege('authenticated', 'public.get_team_credits()', 'EXECUTE'), 'authenticated revoked on get_team_credits()'),
    (29, '20261123e', '20261123e_grant_my_team_id',              has_function_privilege('authenticated', 'public.my_team_id(boolean)', 'EXECUTE'), 'authenticated granted on my_team_id(boolean)'),
    (30, '20261123f', '20261123f_service_catalog',               exists (select 1 from information_schema.columns where table_schema='public' and table_name='offer_profiles' and column_name='service_type'), 'column public.offer_profiles.service_type'),
    (31, '20261123g', '20261123g_opportunity_intelligence',      exists (select 1 from information_schema.columns where table_schema='public' and table_name='leads' and column_name='outreach_approved'), 'column public.leads.outreach_approved'),
    (32, '20261124a', '20261124a_voice',                         exists (select 1 from information_schema.columns where table_schema='public' and table_name='team_about' and column_name='voice_notes'), 'column public.team_about.voice_notes'),
    (33, '20261130a', '20261130a_assistant_threads',             to_regclass('public.assistant_threads') is not null, 'table public.assistant_threads')
) as checks(sort_order, number, name, applied, checked_object)
order by sort_order;
```
