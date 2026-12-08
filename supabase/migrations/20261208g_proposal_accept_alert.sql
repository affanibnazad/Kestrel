-- 20261208g_proposal_accept_alert.sql (needs 20261208a, 20261208b)
-- When a client accepts a proposal, the team gets an email (8 Dec 2026). /api/proposals/accept asks
-- proposal_accept_alert() right after accept_proposal() succeeds. It returns who to tell and what to say, once per
-- proposal (alert_sent_at), and only with the server secret, so nobody can read team emails through it.
-- The email goes to the person who made the proposal while they are still in the team, else to the team's first owner.

alter table public.proposals add column if not exists alert_sent_at timestamptz;

create or replace function public.proposal_accept_alert(server_secret text, p_token text) returns json
language plpgsql security definer set search_path = public, auth as $$
declare p proposals; em text; lead_name text; team_name text;
begin
  if not public.mail_server_ok(server_secret) then raise exception 'Not allowed'; end if;
  if coalesce(p_token, '') !~ '^[0-9a-f]{64}$' then return null; end if;
  update proposals set alert_sent_at = now()
  where token = p_token and status = 'accepted' and alert_sent_at is null
  returning * into p;
  if p.id is null then return null; end if;
  select u.email into em from members m join auth.users u on u.id = m.user_id
  where m.team_id = p.team_id and m.user_id = p.created_by limit 1;
  if em is null then
    select u.email into em from members m join auth.users u on u.id = m.user_id
    where m.team_id = p.team_id and m.role = 'owner' order by m.joined_at limit 1;
  end if;
  if em is null then return null; end if;
  select name into lead_name from leads where id = p.lead_id;
  select name into team_name from teams where id = p.team_id;
  return json_build_object('email', em, 'team', team_name, 'lead', lead_name, 'title', p.title, 'price', p.price,
    'currency', p.currency, 'accepted_name', p.accepted_name, 'accepted_at', p.accepted_at);
end $$;
revoke all on function public.proposal_accept_alert(text, text) from public, anon, authenticated;
grant execute on function public.proposal_accept_alert(text, text) to anon, authenticated;

notify pgrst, 'reload schema';
