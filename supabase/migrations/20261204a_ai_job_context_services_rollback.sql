-- Rollback of 20261204a: ai_job_context() exactly as in 080 (no 'active_services').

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
