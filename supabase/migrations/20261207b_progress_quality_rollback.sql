-- Rollback of 20261207b: ext_push_progress / ext_pull_progress exactly as in 004, then drop the two columns.

begin;

create or replace function public.ext_push_progress(k text, rows jsonb) returns integer
language plpgsql security definer set search_path = public as $$
declare r extension_keys; n integer;
begin
  r := ext_owner(k);
  insert into progress (team_id, key, status, found, saved, by_user, at)
  select r.team_id, x.key, x.status, x.found, x.saved, r.user_id, coalesce(x.at, now())
  from jsonb_to_recordset(rows) as x(key text, status text, found integer, saved integer, at timestamptz)
  where coalesce(x.key, '') <> '' and x.status in ('done', 'partial')
  on conflict (team_id, key) do update set
    status = case when progress.status = 'done' then 'done' else excluded.status end,
    found = greatest(coalesce(progress.found, 0), coalesce(excluded.found, 0)),
    saved = greatest(coalesce(progress.saved, 0), coalesce(excluded.saved, 0)),
    by_user = excluded.by_user, at = greatest(progress.at, excluded.at);
  get diagnostics n = row_count;
  return n;
end $$;

create or replace function public.ext_pull_progress(k text) returns json
language plpgsql security definer set search_path = public as $$
declare r extension_keys;
begin
  r := ext_owner(k);
  return coalesce((select json_object_agg(p.key, json_build_object('status', p.status, 'found', p.found, 'saved', p.saved, 'at', (extract(epoch from p.at) * 1000)::bigint))
                   from progress p where p.team_id = r.team_id), '{}'::json);
end $$;

alter table public.progress drop column if exists with_website, drop column if exists with_email;

commit;

notify pgrst, 'reload schema';
