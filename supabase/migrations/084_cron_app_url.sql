-- 084_cron_app_url.sql
-- Job 3: Replace hard-coded https://kestrelleads.com URLs in pg_cron jobs with Vault secret 'kestrel:app-url'
-- and ensure kestrel-mail-tick also fires when queued ai_jobs are due.
--
-- PREREQUISITE (run BEFORE this migration):
--   Staging: select vault.create_secret('https://<your-staging-url>', 'kestrel:app-url');
--   Live:    select vault.create_secret('https://kestrelleads.com', 'kestrel:app-url');

-- 1. Fail immediately if 'kestrel:app-url' is not present in Vault so we never break live cron.
do $$ begin
  if not exists (select 1 from vault.decrypted_secrets where name = 'kestrel:app-url') then
    raise exception 'Add Vault secret kestrel:app-url first (live: https://kestrelleads.com)';
  end if;
end $$;

-- 2. Reads 'kestrel:app-url' from Vault only if it is a strict https://<host> URL (no trailing slash).
create or replace function public.cron_app_url()
returns text
language plpgsql
stable
security definer
set search_path = public, vault
as $$
declare
  v text;
begin
  select trim(decrypted_secret) into v
  from vault.decrypted_secrets
  where name = 'kestrel:app-url'
  limit 1;

  if v ~ '^https://[a-z0-9.-]+$' then
    return v;
  end if;
  return null;
end;
$$;

revoke all on function public.cron_app_url() from public, anon, authenticated;

-- 3. Mail-tick due predicate: exact 055 conditions OR queued ai_jobs due now (safe when 079 is not applied yet).
create or replace function public.mail_tick_due()
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  has_ai_job boolean := false;
begin
  if exists (select 1 from public.campaigns where status = 'running')
     or exists (select 1 from public.campaign_leads where first_sent_at > now() - interval '30 days')
     or exists (select 1 from public.scheduled_answers where status = 'waiting' and send_at <= now())
     or exists (
       select 1 from public.mailboxes m
       where m.status in ('ok', 'paused')
         and not exists (
           select 1 from public.domain_monitor dm
           where dm.team_id = m.team_id
             and dm.domain = lower(split_part(m.email, '@', 2))
             and dm.checked_at > now() - interval '23 hours'
         )
     ) then
    return true;
  end if;

  if to_regclass('public.ai_jobs') is not null then
    execute 'select exists (select 1 from public.ai_jobs where status = ''queued'' and run_after <= now())'
      into has_ai_job;
    if coalesce(has_ai_job, false) then
      return true;
    end if;
  end if;

  return false;
end;
$$;

revoke all on function public.mail_tick_due() from public, anon, authenticated;

-- 4. Reschedule all three HTTP cron jobs to call their own project's cron_app_url().
do $$ begin
  if exists (select 1 from cron.job where jobname = 'kestrel-mail-tick') then
    perform cron.unschedule('kestrel-mail-tick');
  end if;
  perform cron.schedule('kestrel-mail-tick', '* * * * *', $job$
    select net.http_post(
      url := public.cron_app_url() || '/api/mail/tick',
      headers := jsonb_build_object('content-type', 'application/json',
        'x-kestrel-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'kestrel:mail-server-secret' limit 1)),
      body := '{}'::jsonb, timeout_milliseconds := 55000)
    where public.cron_app_url() is not null
      and public.mail_tick_due();
  $job$);

  if exists (select 1 from cron.job where jobname = 'kestrel-placement') then
    perform cron.unschedule('kestrel-placement');
  end if;
  perform cron.schedule('kestrel-placement', '* * * * *', $job$
    select net.http_post(
      url := public.cron_app_url() || '/api/mail/placement',
      headers := jsonb_build_object('content-type', 'application/json',
        'x-kestrel-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'kestrel:mail-server-secret' limit 1)),
      body := '{}'::jsonb, timeout_milliseconds := 55000)
    where public.cron_app_url() is not null
      and (
        exists (select 1 from public.placement_tests where status in ('sending', 'checking'))
        or exists (
          select 1 from public.placement_settings s
          where s.weekly
            and not exists (
              select 1 from public.placement_tests p
              where p.team_id = s.team_id and p.created_at > now() - interval '7 days'
            )
        )
      );
  $job$);

  if exists (select 1 from cron.job where jobname = 'kestrel-autopilot-tick') then
    perform cron.unschedule('kestrel-autopilot-tick');
  end if;
  perform cron.schedule('kestrel-autopilot-tick', '*/10 * * * *', $job$
    select net.http_post(
      url := public.cron_app_url() || '/api/autopilot/tick',
      headers := jsonb_build_object('content-type', 'application/json',
        'x-kestrel-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'kestrel:mail-server-secret' limit 1)),
      body := '{}'::jsonb, timeout_milliseconds := 58000)
    where public.cron_app_url() is not null
      and exists (select 1 from public.autopilot where is_on);
  $job$);
end $$;

notify pgrst, 'reload schema';

-- Verification checks (read-only after applying 084):
--   1. No cron job hard-codes kestrelleads.com (must return 0 rows):
--      select jobname, active, (command ilike '%kestrelleads.com%') as has_kestrelleads_com
--      from cron.job where command ilike '%kestrelleads.com%';
--   2. Inspect resolved URL and mail tick check:
--      select public.cron_app_url();
--      select public.mail_tick_due();
--   3. Confirm anon/authenticated cannot invoke helpers:
--      set local role authenticated; select public.cron_app_url();  -- must error permission denied
--      set local role authenticated; select public.mail_tick_due(); -- must error permission denied
