-- 085_cancel_ai_jobs_rollback.sql
drop function if exists public.cancel_ai_jobs(uuid[]);

notify pgrst, 'reload schema';
