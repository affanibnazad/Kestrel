-- Read-only check: lists jobname, active, and whether command contains 'kestrelleads.com'.
-- Expected: 0 rows after migration 084 (supabase/migrations/084_cron_app_url.sql).
select
  jobname,
  active,
  (command ilike '%kestrelleads.com%') as contains_kestrelleads_com
from cron.job
where command ilike '%kestrelleads.com%'
order by jobname;
