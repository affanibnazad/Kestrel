-- 20261208b_proposals_accept_version.sql (needs 20261208a)
-- The client accepts exactly what they saw. proposal_public gives a version (a fingerprint of the text, price and
-- currency); accept_proposal needs it and refuses with status 'changed' when the team edited the proposal after the
-- page was opened. The page then reloads and shows the new text. (Security review, 8 Dec 2026.)

create or replace function public._proposal_version(p proposals) returns text
language sql immutable set search_path = public as $$
  select md5(concat_ws(chr(31), p.title, p.problem, p.plan, p.deliverables::text, p.timeline, p.price::text, p.currency));
$$;
revoke all on function public._proposal_version(proposals) from public, anon, authenticated;

create or replace function public.proposal_public(p_token text) returns json
language plpgsql stable security definer set search_path = public as $$
declare p proposals; team_name text; lead_name text;
begin
  if coalesce(p_token, '') !~ '^[0-9a-f]{64}$' then return null; end if;
  select * into p from proposals where token = p_token;
  if p.id is null or p.status = 'draft' then return null; end if;
  if p.status = 'withdrawn' then return json_build_object('status', 'withdrawn'); end if;
  select name into team_name from teams where id = p.team_id;
  select name into lead_name from leads where id = p.lead_id;
  return json_build_object('team', team_name, 'lead', lead_name, 'title', p.title, 'problem', p.problem, 'plan', p.plan,
    'deliverables', p.deliverables, 'timeline', p.timeline, 'price', p.price, 'currency', p.currency, 'status', p.status,
    'accepted_name', p.accepted_name, 'accepted_at', p.accepted_at, 'version', public._proposal_version(p));
end $$;

drop function if exists public.accept_proposal(text, text);
create or replace function public.accept_proposal(p_token text, p_name text, p_version text) returns json
language plpgsql security definer set search_path = public as $$
declare p proposals; nm text := left(regexp_replace(trim(coalesce(p_name, '')), '\s+', ' ', 'g'), 80);
begin
  if coalesce(p_token, '') !~ '^[0-9a-f]{64}$' then return json_build_object('ok', false, 'status', 'missing'); end if;
  if length(nm) < 2 then raise exception 'Type your name to accept.'; end if;
  select * into p from proposals where token = p_token for update;
  if p.id is null or p.status = 'draft' then return json_build_object('ok', false, 'status', 'missing'); end if;
  if p.status <> 'sent' then return json_build_object('ok', false, 'status', p.status); end if;
  if p_version is distinct from public._proposal_version(p) then return json_build_object('ok', false, 'status', 'changed'); end if;
  update proposals set status = 'accepted', accepted_at = now(), accepted_name = nm, updated_at = now() where id = p.id;
  perform public._lead_result_won(p.lead_id, p.price, p.currency, null);
  return json_build_object('ok', true, 'status', 'accepted');
end $$;
revoke all on function public.accept_proposal(text, text, text) from public;
grant execute on function public.accept_proposal(text, text, text) to anon, authenticated;

notify pgrst, 'reload schema';
