-- Rollback of 20261208f_mail_scan_backoff.sql: back to the 018 mail_scan_due (every inbox read about every minute).
create or replace function public.mail_scan_due(server_secret text, max_n integer) returns json
language plpgsql security definer set search_path = public, vault as $$
declare out jsonb := '[]'::jsonb; b record; pw text; since timestamptz;
begin
  if not public.mail_server_ok(server_secret) then raise exception 'Not allowed'; end if;
  for b in
    select m.* from mailboxes m
    where m.imap_host is not null and m.status in ('ok', 'paused')
      and coalesce(m.scanned_at, '-infinity') < now() - interval '50 seconds'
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
