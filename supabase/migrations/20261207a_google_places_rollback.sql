-- Rollback of 20261207a: removes places_key_for_server, puts key_for_check and the team_keys check back as in 056.
-- Deletes saved Google Places keys first (the old check would refuse them). Their Vault secrets are removed by the
-- vault cleanup trigger (20261123b).
-- Run: node scripts/run-sql.mjs supabase/migrations/20261207a_google_places_rollback.sql

begin;

drop function if exists public.places_key_for_server(text);

delete from public.team_keys where service = 'googlePlaces';

alter table public.team_keys drop constraint if exists team_keys_service_check;
alter table public.team_keys add constraint team_keys_service_check
  check (service in ('companiesHouse', 'hunter', 'listenNotes', 'anthropic', 'openai', 'gemini', 'openrouter', 'groq', 'nvidia', 'hubspot', 'pipedrive', 'apollo', 'findymail'));

create or replace function public.key_for_check(server_secret text, service text) returns text
language plpgsql stable security definer set search_path = public, vault as $$
declare t uuid := public.my_team_id(true); v text;
begin
  if not public.mail_server_ok(server_secret) then raise exception 'Not allowed'; end if;
  if t is null then raise exception 'Only the owner or a manager can test keys'; end if;
  if service not in ('companiesHouse', 'hunter', 'listenNotes', 'anthropic', 'openai', 'gemini', 'openrouter', 'groq', 'nvidia', 'hubspot', 'pipedrive', 'apollo', 'findymail') then raise exception 'Unknown service'; end if;
  select s.decrypted_secret into v from team_keys k join vault.decrypted_secrets s on s.id = k.secret_id where k.team_id = t and k.service = key_for_check.service;
  return v;
end $$;

commit;

notify pgrst, 'reload schema';
