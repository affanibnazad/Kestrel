-- Kestrel 20261207a: Find leads → Search Google Maps inside the App (Google Places API, the team's own key).
-- 1. 'googlePlaces' becomes an allowed team key (Integrations → Services), stored in Vault like every other key.
-- 2. key_for_check (latest: 056) also accepts it, so Test works on the key card.
-- 3. places_key_for_server: the App's server reads the key to run a search. Same rules as finder_keys_for_server (037):
--    the server secret AND a signed-in owner, manager or researcher of an active team. The key never reaches a browser.
-- Additive only: widens one check and two lists, adds one function. No table, no data change.
-- Run (staging first): node scripts/run-sql.mjs --staging supabase/migrations/20261207a_google_places.sql
--                      node scripts/run-sql.mjs supabase/migrations/20261207a_google_places.sql   (safe to run again)

-- ---------- 1. allowed services in team_keys (056 list + googlePlaces)
alter table public.team_keys drop constraint if exists team_keys_service_check;
alter table public.team_keys add constraint team_keys_service_check
  check (service in ('companiesHouse', 'hunter', 'listenNotes', 'anthropic', 'openai', 'gemini', 'openrouter', 'groq', 'nvidia', 'hubspot', 'pipedrive', 'apollo', 'findymail', 'googlePlaces'));

-- ---------- 2. key_for_check: exactly 056 with googlePlaces added
create or replace function public.key_for_check(server_secret text, service text) returns text
language plpgsql stable security definer set search_path = public, vault as $$
declare t uuid := public.my_team_id(true); v text;
begin
  if not public.mail_server_ok(server_secret) then raise exception 'Not allowed'; end if;
  if t is null then raise exception 'Only the owner or a manager can test keys'; end if;
  if service not in ('companiesHouse', 'hunter', 'listenNotes', 'anthropic', 'openai', 'gemini', 'openrouter', 'groq', 'nvidia', 'hubspot', 'pipedrive', 'apollo', 'findymail', 'googlePlaces') then raise exception 'Unknown service'; end if;
  select s.decrypted_secret into v from team_keys k join vault.decrypted_secrets s on s.id = k.secret_id where k.team_id = t and k.service = key_for_check.service;
  return v;
end $$;
revoke all on function public.key_for_check(text, text) from public, anon;
grant execute on function public.key_for_check(text, text) to authenticated;

-- ---------- 3. the Places key for a search (same rules as finder_keys_for_server, 037)
create or replace function public.places_key_for_server(server_secret text) returns text
language plpgsql stable security definer set search_path = public, vault as $$
declare t uuid; v text;
begin
  if not public.mail_server_ok(server_secret) then raise exception 'Not allowed'; end if;
  select m.team_id into t from members m where m.user_id = auth.uid() and m.role in ('owner', 'manager', 'researcher') order by m.joined_at limit 1;
  if t is null then raise exception 'Only people who can change leads can search for leads'; end if;
  if not public.team_active(t) then raise exception 'PLAN_NEEDED: Your free trial has ended. Choose a plan to keep finding leads.'; end if;
  select s.decrypted_secret into v from team_keys k join vault.decrypted_secrets s on s.id = k.secret_id where k.team_id = t and k.service = 'googlePlaces';
  return v;
end $$;
revoke all on function public.places_key_for_server(text) from public, anon;
grant execute on function public.places_key_for_server(text) to authenticated;

notify pgrst, 'reload schema';
