-- 085_cancel_ai_jobs.sql
-- Allow a team editor (owner/admin/member, not viewer) to cancel their team's still-queued ai_jobs.
-- Running jobs are never touched. Cancelled jobs become status='skipped' with last_error='Cancelled'.

create or replace function public.cancel_ai_jobs(p_ids uuid[])
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count integer := 0;
begin
  if auth.uid() is null then
    raise exception 'Not allowed';
  end if;

  if p_ids is null or coalesce(array_length(p_ids, 1), 0) = 0 then
    return 0;
  end if;

  -- Caller must be able to edit every referenced job's team (never mix or cancel across teams).
  if exists (
    select 1
    from public.ai_jobs j
    where j.id = any(p_ids)
      and not public.can_edit(j.team_id)
  ) then
    raise exception 'Not allowed';
  end if;

  update public.ai_jobs
  set status = 'skipped',
      locked_until = null,
      last_error = 'Cancelled',
      updated_at = now()
  where id = any(p_ids)
    and status = 'queued'
    and public.can_edit(team_id);

  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke all on function public.cancel_ai_jobs(uuid[]) from public, anon;
grant execute on function public.cancel_ai_jobs(uuid[]) to authenticated;

notify pgrst, 'reload schema';
