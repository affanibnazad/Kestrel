-- 20261208c_proposals_sent_needs_price.sql (needs 20261208a)
-- A sent proposal keeps a price. Before this, save_proposal let the team clear the price of a proposal whose link was
-- already shared, so the client's page showed no price and accepting saved a Won result with no value. Same function
-- as 20261208a with one more rule. (Final review, 8 Dec 2026.)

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
  if p.status = 'sent' and p_price is null then raise exception 'A sent proposal needs a price.'; end if;
  update proposals set service_id = p_service, title = left(trim(p_title), 120), problem = left(coalesce(p_problem, ''), 2000),
    plan = left(coalesce(p_plan, ''), 2000), deliverables = items, timeline = left(coalesce(p_timeline, ''), 2000),
    price = round(p_price, 2), currency = cur, updated_at = now()
  where id = p.id;
  return p.id;
end $$;

revoke all on function public.save_proposal(uuid, uuid, uuid, text, text, text, jsonb, text, numeric, text) from public, anon;
grant execute on function public.save_proposal(uuid, uuid, uuid, text, text, text, jsonb, text, numeric, text) to authenticated;
