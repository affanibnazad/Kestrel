-- STAGING ONLY (kestrel-staging, ref xjqtgvhnbyepfinqonzm). NEVER run this on live: on live these jobs MUST call kestrelleads.com.
--   node scripts/run-sql.mjs --staging scripts/staging-disable-prod-cron.sql
-- Why (29 Nov 2026): the shared migrations (017, 032, 042, 055) schedule pg_cron jobs that POST to the production site
-- https://kestrelleads.com/api/... every minute. On staging that means staging's timer calls production. Staging has no
-- deployed server (tests run on localhost:3333), so the jobs are paused, not repointed.
-- Reversible: this only sets active = false. To turn them back on, run the last statement with active = true.

update cron.job
set active = false
where command ilike '%https://kestrelleads.com/api/%'
  and active;

select jobid, jobname, schedule, active, left(regexp_replace(command, '\s+', ' ', 'g'), 120) as command_start
from cron.job
order by jobid;

-- Undo (staging only):
-- update cron.job set active = true where command ilike '%https://kestrelleads.com/api/%';
