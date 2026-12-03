-- 20261204a_ai_job_context_services.sql
-- Service Matching step 2 (docs/SERVICE_MATCHING_PLAN.md): ai_job_context() also returns 'active_services',
-- the team's active offer_profiles, so the background worker scores against every active service.
-- Same function as 080 plus one key. Additive: existing keys, signature, owner and grants are unchanged.
-- Needs offer_profiles.active (20261123f). Rollback: 20261204a_ai_job_context_services_rollback.sql.

begin;

create or replace function public.ai_job_context(
  server_secret text,
  p_team_id uuid,
  p_lead_id uuid,
  p_offer_id uuid default null,
  p_sequence_id uuid default null
) returns json
language plpgsql
stable
security definer
set search_path = public, vault
as $$
declare
  ai public.team_ai;
  prov text;
begin
  if not public.mail_server_ok(server_secret) or p_team_id is null or p_lead_id is null then
    raise exception 'Not allowed';
  end if;

  if not public.team_active(p_team_id) then
    return null;
  end if;

  select * into ai from public.team_ai where team_id = p_team_id;
  prov := coalesce(ai.provider, 'anthropic');

  return json_build_object(
    'lead', (
      select row_to_json(x) from (
        select l.id, l.team_id, l.email, l.website, l.data, l.outreach_approved
        from public.leads l
        where l.id = p_lead_id and l.team_id = p_team_id
      ) x
    ),
    'offer', (
      select row_to_json(o)
      from public.offer_profiles o
      where o.team_id = p_team_id
        and (p_offer_id is null or o.id = p_offer_id)
      -- No offer given: the team's current offer (team_ai.offer_id) first, then by name.
      order by (o.id = ai.offer_id) desc nulls last, o.name
      limit 1
    ),
    -- Service Matching step 2: every active service, so background scoring matches against all of them (same as /api/ai).
    'active_services', (
      select coalesce(json_agg(row_to_json(o) order by o.name), '[]'::json)
      from public.offer_profiles o
      where o.team_id = p_team_id
        and o.active is not false
    ),
    'sequence', (
      select s.steps
      from public.sequences s
      where s.team_id = p_team_id and s.id = p_sequence_id
    ),
    -- No team_ai row: null, not an object of nulls (the app treats a missing row as no settings).
    'settings', case when ai.team_id is null then null else row_to_json(ai) end,
    'about', (
      select row_to_json(ab)
      from public.team_about ab
      where ab.team_id = p_team_id
    ),
    'team_plan', (
      select json_build_object(
        'plan', t.plan,
        'paid_until', t.paid_until,
        -- teams has no access_until / access_plan columns: they come from team_access() (009_access.sql), as in my_account.
        'access_until', (public.team_access(t.id)).ends_at,
        'access_plan', (public.team_access(t.id)).plan
      )
      from public.teams t
      where t.id = p_team_id
    ),
    'key', (
      select s.decrypted_secret
      from public.team_keys k
      join vault.decrypted_secrets s on s.id = k.secret_id
      where k.team_id = p_team_id and k.service = prov
      limit 1
    ),
    'dnc_too_long', (select count(*) > 50000 from public.do_not_contact where team_id = p_team_id),
    'dnc', (
      select coalesce(json_agg(d.entry), '[]'::json)
      from (
        select entry
        from public.do_not_contact
        where team_id = p_team_id
        order by entry
        limit 50000
      ) d
    )
  );
end $$;

commit;
