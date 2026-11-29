-- 083_platform_keys.sql
-- Job 5: Owner -> Keys overview, Resend API key & contact inbox stored in Supabase Vault,
-- server-only platform_mail_config(server_secret), and admin-only owner_key_audit log.

-- 1. Single-row platform mail settings (Vault reference + last4 only, never raw key).
create table if not exists public.platform_settings (
  id               boolean primary key default true check (id),
  resend_secret_id uuid,
  resend_last4     text check (resend_last4 is null or length(resend_last4) <= 8),
  contact_inbox    text check (contact_inbox is null or (length(contact_inbox) <= 200 and contact_inbox ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$')),
  checked_at       timestamptz,
  check_ok         boolean,
  check_note       text check (check_note is null or length(check_note) <= 300),
  updated_at       timestamptz,
  updated_by       uuid references auth.users (id) on delete set null
);

alter table public.platform_settings enable row level security;
revoke all on public.platform_settings from anon, authenticated;
insert into public.platform_settings (id) values (true) on conflict (id) do nothing;

-- 2. Audit log for admin key actions (never stores any key characters other than last4).
create table if not exists public.owner_key_audit (
  id        bigint generated always as identity primary key,
  at        timestamptz not null default now(),
  actor     uuid references auth.users (id) on delete set null,
  key_name  text not null check (length(key_name) between 1 and 80),
  action    text not null check (action in ('set', 'remove', 'test')),
  ok        boolean not null default true,
  note      text check (note is null or length(note) <= 300)
);

create index if not exists owner_key_audit_at_idx on public.owner_key_audit (at desc);

alter table public.owner_key_audit enable row level security;
revoke all on public.owner_key_audit from anon, authenticated;

-- 3. Admin-only setters / removers / check recorders for Resend & Contact inbox.
create or replace function public.set_resend_key(value text)
returns void
language plpgsql
security definer
set search_path = public, vault
as $$
declare
  v   text := trim(coalesce(value, ''));
  old uuid;
begin
  if not coalesce(public.is_admin(), false) then
    raise exception 'Only Kestrel admins can change platform keys';
  end if;
  if length(v) < 20 or length(v) > 400 or v ~ '\s' or v !~ '^re_' then
    raise exception 'That does not look like a Resend API key (it starts with re_ and has 20 to 400 characters).';
  end if;

  select resend_secret_id into old from public.platform_settings where id;
  if old is not null then
    perform vault.update_secret(old, v);
  else
    update public.platform_settings
    set resend_secret_id = vault.create_secret(v, 'kestrel:resend-api-key:' || gen_random_uuid(), 'Kestrel Resend API key')
    where id;
  end if;

  update public.platform_settings
  set resend_last4 = right(v, 4),
      updated_at   = now(),
      updated_by   = auth.uid(),
      checked_at   = null,
      check_ok     = null,
      check_note   = null
  where id;

  insert into public.owner_key_audit (actor, key_name, action, ok, note)
  values (auth.uid(), 'Resend API key', 'set', true, 'Saved key ending ' || right(v, 4));
end;
$$;

create or replace function public.remove_resend_key()
returns void
language plpgsql
security definer
set search_path = public, vault
as $$
declare
  old       uuid;
  prev_last text;
begin
  if not coalesce(public.is_admin(), false) then
    raise exception 'Only Kestrel admins can change platform keys';
  end if;

  select resend_secret_id, resend_last4 into old, prev_last from public.platform_settings where id;

  update public.platform_settings
  set resend_secret_id = null,
      resend_last4     = null,
      updated_at       = now(),
      updated_by       = auth.uid(),
      checked_at       = null,
      check_ok         = null,
      check_note       = null
  where id;

  if old is not null then
    delete from vault.secrets where id = old;
  end if;

  insert into public.owner_key_audit (actor, key_name, action, ok, note)
  values (
    auth.uid(),
    'Resend API key',
    'remove',
    true,
    case when prev_last is not null then 'Removed key ending ' || prev_last else 'Removed key' end
  );
end;
$$;

create or replace function public.set_contact_inbox(email text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  addr text := nullif(lower(trim(coalesce(email, ''))), '');
begin
  if not coalesce(public.is_admin(), false) then
    raise exception 'Only Kestrel admins can change contact inbox';
  end if;
  if addr is not null and (length(addr) > 200 or addr !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$') then
    raise exception 'Enter a valid email address or leave blank to use Vercel env.';
  end if;

  update public.platform_settings
  set contact_inbox = addr,
      updated_at    = now(),
      updated_by    = auth.uid()
  where id;

  insert into public.owner_key_audit (actor, key_name, action, ok, note)
  values (
    auth.uid(),
    'Contact inbox',
    case when addr is null then 'remove' else 'set' end,
    true,
    coalesce(addr, 'Cleared (using Vercel env fallback)')
  );
end;
$$;

create or replace function public.record_resend_check(ok boolean, note text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  clean_note text := left(nullif(trim(regexp_replace(coalesce(note, ''), '(re|gsk|sk|sbp)_[A-Za-z0-9_-]{8,}', '[redacted]', 'gi')), ''), 300);
begin
  if not coalesce(public.is_admin(), false) then
    raise exception 'Only Kestrel admins can test platform keys';
  end if;

  update public.platform_settings
  set checked_at = now(),
      check_ok   = coalesce(ok, false),
      check_note = clean_note
  where id;

  insert into public.owner_key_audit (actor, key_name, action, ok, note)
  values (auth.uid(), 'Resend API key', 'test', coalesce(ok, false), clean_note);
end;
$$;

create or replace function public.record_key_audit(
  p_key_name text,
  p_action   text,
  p_ok       boolean,
  p_note     text default null
) returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  clean_name text := left(nullif(trim(coalesce(p_key_name, '')), ''), 80);
  clean_note text := left(nullif(trim(regexp_replace(coalesce(p_note, ''), '(re|gsk|sk|sbp)_[A-Za-z0-9_-]{8,}', '[redacted]', 'gi')), ''), 300);
begin
  if not coalesce(public.is_admin(), false) then
    raise exception 'Only Kestrel admins can write key audit rows';
  end if;
  if clean_name is null or p_action not in ('set', 'remove', 'test') then
    raise exception 'Invalid audit entry';
  end if;

  insert into public.owner_key_audit (actor, key_name, action, ok, note)
  values (auth.uid(), clean_name, p_action, coalesce(p_ok, false), clean_note);
end;
$$;

-- 4. ONLY server function that returns the decrypted Resend key (gated by mail_server_ok).
create or replace function public.platform_mail_config(server_secret text)
returns json
language plpgsql
stable
security definer
set search_path = public, vault
as $$
declare
  s public.platform_settings;
  k text;
begin
  if not public.mail_server_ok(server_secret) then
    raise exception 'Not allowed';
  end if;

  select * into s from public.platform_settings where id;
  if s.resend_secret_id is not null then
    select decrypted_secret into k from vault.decrypted_secrets where id = s.resend_secret_id;
  end if;

  return json_build_object(
    'resend_key', k,
    'contact_inbox', s.contact_inbox
  );
end;
$$;

-- 5. Admin-only key audit reader.
create or replace function public.owner_keys_audit(p_limit integer default 20)
returns json
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  n integer := greatest(1, least(coalesce(p_limit, 20), 100));
begin
  if not coalesce(public.is_admin(), false) then
    raise exception 'Only Kestrel admins can read key audit logs';
  end if;

  return coalesce((
    select json_agg(row_to_json(x))
    from (
      select
        a.id,
        a.at,
        a.actor,
        u.email as actor_email,
        a.key_name,
        a.action,
        a.ok,
        a.note
      from public.owner_key_audit a
      left join auth.users u on u.id = a.actor
      order by a.at desc, a.id desc
      limit n
    ) x
  ), '[]'::json);
end;
$$;

-- 6. Admin-only platform keys overview: reads metadata from existing tables only, never copying secrets.
create or replace function public.owner_keys_overview()
returns json
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  rows_out  jsonb := '[]'::jsonb;
  slot_rows jsonb := '[]'::jsonb;
  asst_rows jsonb := '[]'::jsonb;
  v_inbox   text;
  g_row     jsonb;
  ver_row   jsonb;
  lem_row   jsonb;
  res_row   jsonb;
  cla_row   jsonb;
begin
  if not coalesce(public.is_admin(), false) then
    raise exception 'Only Kestrel admins can read platform keys';
  end if;

  if to_regclass('public.ai_slots') is not null then
    execute $q$
      select coalesce(jsonb_agg(
        jsonb_build_object(
          'id', 'ai_slot:' || s.slot,
          'name', case s.slot
            when 'swift' then 'AI Slot · Swift'
            when 'talon' then 'AI Slot · Talon'
            when 'nest'  then 'AI Slot · Nest'
            else 'AI Slot · ' || s.slot
          end,
          'where', 'vault',
          'has_key', (s.secret_id is not null),
          'last4', null,
          'checked_at', s.updated_at,
          'check_ok', null,
          'check_note', nullif(trim(coalesce(s.provider, '') || case when coalesce(s.model, '') <> '' then ' · ' || s.model else '' end), ''),
          'tab', 'ai',
          'slot', s.slot
        )
        order by case s.slot when 'swift' then 1 when 'talon' then 2 when 'nest' then 3 else 4 end
      ), '[]'::jsonb)
      from public.ai_slots s
    $q$ into slot_rows;
    rows_out := rows_out || coalesce(slot_rows, '[]'::jsonb);
  end if;

  if to_regclass('public.assistant_settings') is not null then
    execute $q$
      select jsonb_build_object(
        'id', 'assistant:anthropic',
        'name', 'Assistant · Claude (legacy)',
        'where', 'vault',
        'has_key', (s.secret_id is not null),
        'last4', s.last4,
        'checked_at', s.checked_at,
        'check_ok', s.check_ok,
        'check_note', s.check_note,
        'tab', 'assistant',
        'provider', 'anthropic'
      )
      from public.assistant_settings s where s.id
    $q$ into cla_row;
    if cla_row is not null then
      rows_out := rows_out || jsonb_build_array(cla_row);
    end if;
  end if;

  if to_regclass('public.assistant_kestrel_keys') is not null then
    execute $q$
      select coalesce(jsonb_agg(
        jsonb_build_object(
          'id', 'assistant:' || k.provider,
          'name', 'Assistant · ' || initcap(k.provider) || ' (legacy)',
          'where', 'vault',
          'has_key', (k.secret_id is not null),
          'last4', k.last4,
          'checked_at', k.checked_at,
          'check_ok', k.check_ok,
          'check_note', k.check_note,
          'tab', 'assistant',
          'provider', k.provider
        )
        order by k.provider
      ), '[]'::jsonb)
      from public.assistant_kestrel_keys k
    $q$ into asst_rows;
    rows_out := rows_out || coalesce(asst_rows, '[]'::jsonb);
  end if;

  if to_regclass('public.google_mail_settings') is not null then
    execute $q$
      select jsonb_build_object(
        'id', 'google_mail',
        'name', 'Google OAuth Client Secret',
        'where', 'vault',
        'has_key', (s.secret_id is not null and s.client_id is not null),
        'last4', null,
        'checked_at', s.updated_at,
        'check_ok', null,
        'check_note', case when s.client_id is not null then 'Client ID configured' else null end,
        'tab', 'google'
      )
      from public.google_mail_settings s where s.id
    $q$ into g_row;
    rows_out := rows_out || jsonb_build_array(coalesce(g_row, jsonb_build_object(
      'id', 'google_mail', 'name', 'Google OAuth Client Secret', 'where', 'vault',
      'has_key', false, 'last4', null, 'checked_at', null, 'check_ok', null, 'check_note', null, 'tab', 'google'
    )));
  end if;

  if to_regclass('public.verifier_settings') is not null then
    execute $q$
      select jsonb_build_object(
        'id', 'verifier',
        'name', 'Email Verifier Secret',
        'where', 'vault',
        'has_key', (v.secret_id is not null),
        'last4', null,
        'checked_at', v.checked_at,
        'check_ok', v.check_ok,
        'check_note', v.check_note,
        'tab', 'verifier'
      )
      from public.verifier_settings v where v.id
    $q$ into ver_row;
    if ver_row is not null then
      rows_out := rows_out || jsonb_build_array(ver_row);
    end if;
  end if;

  if to_regclass('public.lemon_settings') is not null then
    execute $q$
      select jsonb_build_object(
        'id', 'lemon',
        'name', 'Lemon Squeezy API Key',
        'where', 'vault',
        'has_key', (l.secret_id is not null),
        'last4', l.last4,
        'checked_at', l.checked_at,
        'check_ok', l.check_ok,
        'check_note', l.check_note,
        'tab', 'offers'
      )
      from public.lemon_settings l where l.id
    $q$ into lem_row;
    if lem_row is not null then
      rows_out := rows_out || jsonb_build_array(lem_row);
    end if;
  end if;

  select
    jsonb_build_object(
      'id', 'resend',
      'name', 'Resend API Key',
      'where', 'vault',
      'has_key', (p.resend_secret_id is not null),
      'last4', p.resend_last4,
      'checked_at', p.checked_at,
      'check_ok', p.check_ok,
      'check_note', p.check_note,
      'tab', 'keys'
    ),
    p.contact_inbox
  into res_row, v_inbox
  from public.platform_settings p where p.id;

  rows_out := rows_out || jsonb_build_array(coalesce(res_row, jsonb_build_object(
    'id', 'resend', 'name', 'Resend API Key', 'where', 'vault',
    'has_key', false, 'last4', null, 'checked_at', null, 'check_ok', null, 'check_note', null, 'tab', 'keys'
  )));

  return json_build_object(
    'keys', rows_out,
    'contact_inbox', v_inbox
  );
end;
$$;

-- Permissions: admin-only RPCs granted to authenticated only (each checks is_admin()).
revoke all on function
  public.set_resend_key(text),
  public.remove_resend_key(),
  public.set_contact_inbox(text),
  public.record_resend_check(boolean, text),
  public.record_key_audit(text, text, boolean, text),
  public.platform_mail_config(text),
  public.owner_keys_audit(integer),
  public.owner_keys_overview()
from public, anon, authenticated;

grant execute on function
  public.set_resend_key(text),
  public.remove_resend_key(),
  public.set_contact_inbox(text),
  public.record_resend_check(boolean, text),
  public.record_key_audit(text, text, boolean, text),
  public.owner_keys_audit(integer),
  public.owner_keys_overview()
to authenticated;

grant execute on function public.platform_mail_config(text) to anon, authenticated;

notify pgrst, 'reload schema';

-- Verification checks (SQL comments — run as tests on staging after applying 083):
--   1. Non-admin caller gets an error from set_resend_key and owner_keys_overview:
--      begin; set local role authenticated; set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-000000000000"}';
--      select public.set_resend_key('re_test_12345678901234567890'); -- must raise 'Only Kestrel admins can change platform keys'
--      select public.owner_keys_overview();                          -- must raise 'Only Kestrel admins can read platform keys'
--      rollback;
--   2. Calling platform_mail_config without the server secret fails:
--      select public.platform_mail_config('wrong-secret');           -- must raise 'Not allowed'
--   3. Calling platform_mail_config with real MAIL_SERVER_SECRET returns {resend_key, contact_inbox} cleanly.
