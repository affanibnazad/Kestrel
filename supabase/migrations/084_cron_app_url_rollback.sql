-- 084_cron_app_url_rollback.sql
-- Restores the exact cron definitions from migrations 055 (kestrel-mail-tick),
-- 032 (kestrel-placement), and 042 (kestrel-autopilot-tick), and drops the 084 helper functions.

do $$ begin
  if exists (select 1 from cron.job where jobname = 'kestrel-mail-tick') then
    perform cron.unschedule('kestrel-mail-tick');
  end if;
  perform cron.schedule('kestrel-mail-tick', '* * * * *', $job$
    select net.http_post(
      url := 'https://kestrelleads.com/api/mail/tick',
      headers := jsonb_build_object('content-type', 'application/json',
        'x-kestrel-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'kestrel:mail-server-secret' limit 1)),
      body := '{}'::jsonb, timeout_milliseconds := 55000)
    where exists (select 1 from public.campaigns where status = 'running')
       or exists (select 1 from public.campaign_leads where first_sent_at > now() - interval '30 days')
       or exists (select 1 from public.scheduled_answers where status = 'waiting' and send_at <= now())
       or exists (select 1 from public.mailboxes m where m.status in ('ok', 'paused')
                  and not exists (select 1 from public.domain_monitor dm where dm.team_id = m.team_id
                                  and dm.domain = lower(split_part(m.email, '@', 2)) and dm.checked_at > now() - interval '23 hours'));
  $job$);

  if exists (select 1 from cron.job where jobname = 'kestrel-placement') then
    perform cron.unschedule('kestrel-placement');
  end if;
  perform cron.schedule('kestrel-placement', '* * * * *', $job$
    select net.http_post(
      url := 'https://kestrelleads.com/api/mail/placement',
      headers := jsonb_build_object('content-type', 'application/json',
        'x-kestrel-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'kestrel:mail-server-secret' limit 1)),
      body := '{}'::jsonb, timeout_milliseconds := 55000)
    where exists (select 1 from public.placement_tests where status in ('sending', 'checking'))
       or exists (select 1 from public.placement_settings s where s.weekly
                  and not exists (select 1 from public.placement_tests p where p.team_id = s.team_id and p.created_at > now() - interval '7 days'));
  $job$);

  if exists (select 1 from cron.job where jobname = 'kestrel-autopilot-tick') then
    perform cron.unschedule('kestrel-autopilot-tick');
  end if;
  perform cron.schedule('kestrel-autopilot-tick', '*/10 * * * *', $job$
    select net.http_post(
      url := 'https://kestrelleads.com/api/autopilot/tick',
      headers := jsonb_build_object('content-type', 'application/json',
        'x-kestrel-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'kestrel:mail-server-secret' limit 1)),
      body := '{}'::jsonb, timeout_milliseconds := 58000)
    where exists (select 1 from public.autopilot where is_on);
  $job$);
end $$;

drop function if exists public.mail_tick_due();
drop function if exists public.cron_app_url();

notify pgrst, 'reload schema';
