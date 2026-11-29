-- 082_enqueue_ai_jobs_payload.sql
-- AI-4b: queued write jobs lost Kestrel's default sequence (first email + day 5, 10, 15).
-- The App sends sequence "default" (not an id), /api/ai/enqueue only passed sequence ids, so the worker wrote a
-- first email only and the saved draft replaced the lead's follow-ups (staging tick test, 29 Nov 2026).
-- enqueue_ai_jobs now takes a small payload ({"sequence": "default"}) that is stored on the job for the worker.
-- Needs 079. Safe to run again.

begin;

drop function if exists public.enqueue_ai_jobs(uuid, uuid[], text, uuid, uuid);

create or replace function public.enqueue_ai_jobs(
  p_team_id uuid,
  p_lead_ids uuid[],
  p_kind text,
  p_offer_id uuid default null,
  p_sequence_id uuid default null,
  p_payload jsonb default '{}'::jsonb
) returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count integer := 0;
  v_distinct_count integer := 0;
  v_valid_count integer := 0;
  v_payload jsonb := '{}'::jsonb;
begin
  if p_team_id is null or not public.can_edit(p_team_id) then
    raise exception 'Not allowed';
  end if;
  if p_kind not in ('find_emails', 'research', 'score', 'write', 'qc') then
    raise exception 'Invalid job kind';
  end if;
  if p_offer_id is not null and not exists (
    select 1 from public.offer_profiles where id = p_offer_id and team_id = p_team_id
  ) then
    raise exception 'Not allowed';
  end if;
  if p_sequence_id is not null and not exists (
    select 1 from public.sequences where id = p_sequence_id and team_id = p_team_id
  ) then
    raise exception 'Not allowed';
  end if;
  -- Only known keys are kept, so callers cannot store anything else on the job.
  if p_payload is not null and jsonb_typeof(p_payload) = 'object' and p_payload ->> 'sequence' = 'default' then
    v_payload := jsonb_build_object('sequence', 'default');
  end if;
  if p_lead_ids is null or array_length(p_lead_ids, 1) is null then
    return 0;
  end if;

  select count(distinct x) into v_distinct_count from unnest(p_lead_ids) as x;
  if v_distinct_count > 1000 then
    raise exception 'Too many leads';
  end if;

  select count(*) into v_valid_count
  from public.leads l
  where l.id = any(p_lead_ids) and l.team_id = p_team_id;

  if v_valid_count <> v_distinct_count then
    raise exception 'Not allowed: lead does not belong to team';
  end if;

  insert into public.ai_jobs (team_id, user_id, lead_id, offer_id, sequence_id, kind, payload)
  select distinct p_team_id, auth.uid(), l.id, p_offer_id, p_sequence_id, p_kind, v_payload
  from public.leads l
  where l.id = any(p_lead_ids) and l.team_id = p_team_id
  on conflict do nothing;

  get diagnostics v_count = row_count;
  return v_count;
end $$;

revoke all on function public.enqueue_ai_jobs(uuid, uuid[], text, uuid, uuid, jsonb) from public, anon;
grant execute on function public.enqueue_ai_jobs(uuid, uuid[], text, uuid, uuid, jsonb) to authenticated;

notify pgrst, 'reload schema';
commit;
