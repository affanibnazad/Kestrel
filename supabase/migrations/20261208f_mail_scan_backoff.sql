-- 20261208f_mail_scan_backoff.sql (needs 018_tracking, 074_mail_scan_failure)
-- Gmail inbox reads kept timing out in streaks (live, 24 Nov to 8 Dec 2026: one Gmail inbox 300+ times). After a failed
-- read, Kestrel logged in to the same inbox again the next minute, and Gmail answers frequent logins slowly or not at
-- all. Now an inbox that failed waits before the next read: 1 failure 2 minutes, 2 failures 4, 3 failures 8, then 15.
-- A good read sets scan_failures back to 0 (mail_scan_ok, 074), so a healthy inbox is still read about every minute.
-- Nothing is lost: the next read starts after the last message seen (scan_uid). Same function as 018 plus one line.
create or replace function public.mail_scan_due(server_secret text, max_n integer) returns json
language plpgsql security definer set search_path = public, vault as $$
declare out jsonb := '[]'::jsonb; b record; pw text; since timestamptz;
begin
  if not public.mail_server_ok(server_secret) then raise exception 'Not allowed'; end if;
  for b in
    select m.* from mailboxes m
    where m.imap_host is not null and m.status in ('ok', 'paused')
      and coalesce(m.scanned_at, '-infinity') < now() - interval '50 seconds'
      and (coalesce(m.scan_failures, 0) = 0
        or m.scanned_at < now() - make_interval(mins => least(15, power(2, least(m.scan_failures, 4))::integer)))
      and exists (select 1 from campaign_leads cl where cl.mailbox_id = m.id and cl.first_sent_at > now() - interval '30 days')
    order by coalesce(m.scanned_at, '-infinity')
    limit greatest(1, least(max_n, 8))
    for update skip locked
  loop
    select min(cl.first_sent_at) into since from campaign_leads cl where cl.mailbox_id = b.id and cl.first_sent_at > now() - interval '30 days';
    update mailboxes set scanned_at = now() where id = b.id;
    select decrypted_secret into pw from vault.decrypted_secrets where id = b.secret_id;
    out := out || jsonb_build_array(jsonb_build_object('id', b.id, 'email', b.email, 'imap_host', b.imap_host, 'imap_port', b.imap_port,
      'username', b.username, 'password', pw, 'scan_uid', b.scan_uid, 'scan_validity', b.scan_validity, 'since', since));
  end loop;
  return out;
end $$;
revoke all on function public.mail_scan_due(text, integer) from public;
grant execute on function public.mail_scan_due(text, integer) to anon, authenticated;
notify pgrst, 'reload schema';
