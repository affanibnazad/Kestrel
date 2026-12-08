-- 20261208a_proposals.sql
-- Proposals (After a reply, step 1; design docs/superpowers/specs/2026-12-08-proposals-design.md).
-- A team writes a proposal for a lead, shares a link (/p/<token>), and the client accepts it without an account.
-- Accepting saves the lead as Won with the proposal's price, in the same shape as set_lead_result (database 058).
-- The table is written only through the functions below. Signed-out visitors reach a proposal only by its token,
-- and only the parts shown on the page.

create table if not exists public.proposals (
  id            uuid primary key default gen_random_uuid(),
  team_id       uuid not null references public.teams (id) on delete cascade,
  lead_id       uuid not null references public.leads (id) on delete cascade,
  service_id    uuid references public.offer_profiles (id) on delete set null,
  title         text not null check (length(title) between 1 and 120),
  problem       text not null default '' check (length(problem) <= 2000),
  plan          text not null default '' check (length(plan) <= 2000),
  deliverables  jsonb not null default '[]'::jsonb check (jsonb_typeof(deliverables) = 'array' and jsonb_array_length(deliverables) <= 12 and length(deliverables::text) <= 3000),
  timeline      text not null default '' check (length(timeline) <= 2000),
  price         numeric(12, 2) check (price is null or (price >= 0 and price <= 100000000)),
  currency      text not null default 'USD' check (currency in ('USD', 'EUR', 'GBP', 'BDT', 'AUD', 'CAD', 'INR')),
  status        text not null default 'draft' check (status in ('draft', 'sent', 'accepted', 'withdrawn')),
  token         text unique check (token is null or token ~ '^[0-9a-f]{64}$'),
  created_by    uuid references auth.users (id) on delete set null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  sent_at       timestamptz,
  accepted_at   timestamptz,
  accepted_name text check (accepted_name is null or length(accepted_name) between 2 and 80),
  check (status = 'draft' or token is not null),
  check ((status = 'accepted') = (accepted_at is not null))
);
create index if not exists proposals_lead_idx on public.proposals (lead_id, created_at desc);
create index if not exists proposals_team_idx on public.proposals (team_id);

alter table public.proposals enable row level security;
drop policy if exists "team reads proposals" on public.proposals;
create policy "team reads proposals" on public.proposals for select to authenticated using (public.is_member(team_id));
revoke all on public.proposals from anon, authenticated;
grant select on public.proposals to authenticated;

-- ---------- the lead becomes Won (the same JSON as set_lead_result, 058; by = null when the client accepted)
create or replace function public._lead_result_won(p_lead uuid, p_value numeric, p_currency text, p_by uuid) returns void
language plpgsql security definer set search_path = public as $$
declare t uuid;
begin
  update leads set data = jsonb_set(coalesce(data, '{}'::jsonb), '{result}', jsonb_strip_nulls(jsonb_build_object(
      'stage', 'won', 'value', round(p_value, 2), 'currency', case when p_value is not null then coalesce(nullif(p_currency, ''), 'USD') end,
      'at', now(), 'by', p_by)))
    where id = p_lead returning team_id into t;
  update campaign_leads set stage = 'won', stage_at = now()
    where id = (select x.id from campaign_leads x where x.lead_id = p_lead and x.team_id = t order by x.first_sent_at desc nulls last, x.id desc limit 1);
end $$;
revoke all on function public._lead_result_won(uuid, numeric, text, uuid) from public, anon, authenticated;

-- ---------- save (create or change) a proposal
create or replace function public.save_proposal(p_id uuid, p_lead uuid, p_service uuid, p_title text, p_problem text, p_plan text,
  p_deliverables jsonb, p_timeline text, p_price numeric, p_currency text) returns uuid
language plpgsql security definer set search_path = public as $$
declare l leads; p proposals; items jsonb; cur text := upper(trim(coalesce(p_currency, 'USD')));
begin
  select * into l from leads where id = p_lead;
  if l.id is null or not public.can_edit(l.team_id) then raise exception 'Lead not found'; end if;
  if p_service is not null and not exists (select 1 from offer_profiles o where o.id = p_service and o.team_id = l.team_id) then
    raise exception 'Service not found';
  end if;
  if length(trim(coalesce(p_title, ''))) = 0 then raise exception 'Add a title.'; end if;
  if p_price is not null and (p_price < 0 or p_price > 100000000) then raise exception 'The price must be between 0 and 100,000,000.'; end if;
  if jsonb_typeof(coalesce(p_deliverables, '[]'::jsonb)) <> 'array' then raise exception 'What you get must be a list.'; end if;
  select coalesce(jsonb_agg(left(trim(x), 200)), '[]'::jsonb) into items
    from jsonb_array_elements_text(coalesce(p_deliverables, '[]'::jsonb)) as x where length(trim(x)) > 0;
  if jsonb_array_length(items) > 12 then raise exception 'At most 12 items in What you get.'; end if;
  if p_id is null then
    insert into proposals (team_id, lead_id, service_id, title, problem, plan, deliverables, timeline, price, currency, created_by)
    values (l.team_id, l.id, p_service, left(trim(p_title), 120), left(coalesce(p_problem, ''), 2000), left(coalesce(p_plan, ''), 2000), items,
      left(coalesce(p_timeline, ''), 2000), round(p_price, 2), cur, auth.uid())
    returning * into p;
    return p.id;
  end if;
  select * into p from proposals where id = p_id for update;
  if p.id is null or p.team_id <> l.team_id or p.lead_id <> l.id then raise exception 'Proposal not found'; end if;
  if p.status = 'accepted' then raise exception 'This proposal was accepted and cannot be changed.'; end if;
  if p.status = 'withdrawn' then raise exception 'This proposal was withdrawn. Write a new one.'; end if;
  update proposals set service_id = p_service, title = left(trim(p_title), 120), problem = left(coalesce(p_problem, ''), 2000),
    plan = left(coalesce(p_plan, ''), 2000), deliverables = items, timeline = left(coalesce(p_timeline, ''), 2000),
    price = round(p_price, 2), currency = cur, updated_at = now()
  where id = p.id;
  return p.id;
end $$;

-- ---------- make the link (needs a price)
create or replace function public.send_proposal(p_id uuid) returns text
language plpgsql security definer set search_path = public as $$
declare p proposals;
begin
  select * into p from proposals where id = p_id for update;
  if p.id is null or not public.can_edit(p.team_id) then raise exception 'Proposal not found'; end if;
  if p.status in ('accepted', 'withdrawn') then raise exception 'This proposal is %.', p.status; end if;
  if p.price is null then raise exception 'Add a price before you get the link.'; end if;
  update proposals set status = 'sent', token = coalesce(token, encode(extensions.gen_random_bytes(32), 'hex')),
    sent_at = coalesce(sent_at, now()), updated_at = now()
  where id = p.id returning * into p;
  return p.token;
end $$;

create or replace function public.withdraw_proposal(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare p proposals;
begin
  select * into p from proposals where id = p_id for update;
  if p.id is null or not public.can_edit(p.team_id) then raise exception 'Proposal not found'; end if;
  if p.status = 'accepted' then raise exception 'An accepted proposal cannot be withdrawn.'; end if;
  update proposals set status = 'withdrawn', updated_at = now() where id = p.id;
end $$;

-- ---------- what the client's page shows (signed out). Nothing for drafts or unknown tokens; only the status when withdrawn.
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
    'accepted_name', p.accepted_name, 'accepted_at', p.accepted_at);
end $$;

-- ---------- the client accepts (once; the first accept wins)
create or replace function public.accept_proposal(p_token text, p_name text) returns json
language plpgsql security definer set search_path = public as $$
declare p proposals; nm text := left(regexp_replace(trim(coalesce(p_name, '')), '\s+', ' ', 'g'), 80);
begin
  if coalesce(p_token, '') !~ '^[0-9a-f]{64}$' then return json_build_object('ok', false, 'status', 'missing'); end if;
  if length(nm) < 2 then raise exception 'Type your name to accept.'; end if;
  select * into p from proposals where token = p_token for update;
  if p.id is null or p.status = 'draft' then return json_build_object('ok', false, 'status', 'missing'); end if;
  if p.status <> 'sent' then return json_build_object('ok', false, 'status', p.status); end if;
  update proposals set status = 'accepted', accepted_at = now(), accepted_name = nm, updated_at = now() where id = p.id;
  perform public._lead_result_won(p.lead_id, p.price, p.currency, null);
  return json_build_object('ok', true, 'status', 'accepted');
end $$;

revoke all on function public.save_proposal(uuid, uuid, uuid, text, text, text, jsonb, text, numeric, text) from public, anon;
revoke all on function public.send_proposal(uuid) from public, anon;
revoke all on function public.withdraw_proposal(uuid) from public, anon;
revoke all on function public.proposal_public(text) from public;
revoke all on function public.accept_proposal(text, text) from public;
grant execute on function public.save_proposal(uuid, uuid, uuid, text, text, text, jsonb, text, numeric, text) to authenticated;
grant execute on function public.send_proposal(uuid) to authenticated;
grant execute on function public.withdraw_proposal(uuid) to authenticated;
grant execute on function public.proposal_public(text) to anon, authenticated;
grant execute on function public.accept_proposal(text, text) to anon, authenticated;

notify pgrst, 'reload schema';
