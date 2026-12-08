-- Search progress shows how good each search was: how many saved leads had a website and how many had an email
-- (extension 2.10.1). Additive: two nullable columns, and ext_push_progress / ext_pull_progress also carry them.
-- Older extensions send no counts; their rows keep null, and the App shows a dash.

begin;

alter table public.progress
  add column if not exists with_website integer check (with_website is null or with_website >= 0),
  add column if not exists with_email   integer check (with_email   is null or with_email   >= 0);

create or replace function public.ext_push_progress(k text, rows jsonb) returns integer
language plpgsql security definer set search_path = public as $$
declare r extension_keys; n integer;
begin
  r := ext_owner(k);
  insert into progress (team_id, key, status, found, saved, with_website, with_email, by_user, at)
  select r.team_id, x.key, x.status, x.found, x.saved, x.with_website, x.with_email, r.user_id, coalesce(x.at, now())
  from jsonb_to_recordset(rows) as x(key text, status text, found integer, saved integer, with_website integer, with_email integer, at timestamptz)
  where coalesce(x.key, '') <> '' and x.status in ('done', 'partial')
  on conflict (team_id, key) do update set
    status = case when progress.status = 'done' then 'done' else excluded.status end,
    found = greatest(coalesce(progress.found, 0), coalesce(excluded.found, 0)),
    saved = greatest(coalesce(progress.saved, 0), coalesce(excluded.saved, 0)),
    with_website = case when progress.with_website is null and excluded.with_website is null then null
                        else greatest(coalesce(progress.with_website, 0), coalesce(excluded.with_website, 0)) end,
    with_email = case when progress.with_email is null and excluded.with_email is null then null
                      else greatest(coalesce(progress.with_email, 0), coalesce(excluded.with_email, 0)) end,
    by_user = excluded.by_user, at = greatest(progress.at, excluded.at);
  get diagnostics n = row_count;
  return n;
end $$;

create or replace function public.ext_pull_progress(k text) returns json
language plpgsql security definer set search_path = public as $$
declare r extension_keys;
begin
  r := ext_owner(k);
  return coalesce((select json_object_agg(p.key, json_build_object('status', p.status, 'found', p.found, 'saved', p.saved,
                     'withWebsite', p.with_website, 'withEmail', p.with_email, 'at', (extract(epoch from p.at) * 1000)::bigint))
                   from progress p where p.team_id = r.team_id), '{}'::json);
end $$;

revoke all on function public.ext_push_progress(text, jsonb), public.ext_pull_progress(text) from public;
grant execute on function public.ext_push_progress(text, jsonb), public.ext_pull_progress(text) to anon, authenticated;

commit;

notify pgrst, 'reload schema';
