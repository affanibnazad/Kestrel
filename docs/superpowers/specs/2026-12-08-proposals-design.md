# Proposals (After a reply, Step 1) — design

Date: 8 Dec 2026. Approved by Affan in chat the same day ("Yes, approve it").

## Why

Kestrel finds leads, writes emails, sends them and shows replies. When a lead is interested, the user leaves Kestrel to
write a proposal in another tool, and Kestrel only learns the deal was won if the user drags the card to Won by hand.
Step 1 keeps that moment inside Kestrel: the proposal is written from what Kestrel already knows, the client accepts it
on a link, and the lead becomes Won with the real price. Steps 2 (onboarding) and 3 (client projects) build on it later.

## Goals

- From a lead, the user can ask Kestrel AI for a proposal draft, edit it, set a price, and get a share link.
- The client opens the link without an account, reads the proposal, types their name and clicks Accept.
- Accepting moves the lead to Won with the proposal's price and currency, the same way dragging to Won does today.
- The user sees each proposal's state on the lead: Draft, Sent, Accepted (by whom, when), Withdrawn.

## Non-goals (Step 1)

Taking payment, PDF files, e-signatures, email alerts, view tracking, proposal templates, onboarding, projects.

## Anti-goals (would make it a failure even if it works)

- Kestrel AI inventing a price, a result, a client name, a statistic or anything not in the inputs. **Price is only ever
  typed by the user.** (AGENTS.md: zero fake data.)
- A proposal link that shows another team's data, a draft, or any lead data beyond what is on the proposal.
- A page that looks unlike Kestrel or breaks the design rules (page-rules/00).

## Constraints

- Next.js 16, Supabase, existing patterns: security-definer RPCs with `can_edit()`, AI through `runAiTask` and
  `src/lib/ai-router/tasks.ts`, public token pages like `/unsubscribe`.
- Design lock: SF Pro only, buttons `border-radius: 9999px`, flat 1px borders, no shadows, single outer outline on inputs,
  all four themes on the in-app parts. The public page uses the light Kestrel look of the other public pages (`redeem-page`).
- Migrations: new file `supabase/migrations/20261208a_proposals.sql`, staging first; live only with Affan's OK.
- Tests use real staging data (no mocks).

## Approaches considered

| Approach | Trade-off | Chosen |
|---|---|---|
| **A. Share link + public Accept page** | Client needs nothing; Kestrel records the acceptance and moves the lead. One new public page. | **Yes** (Affan approved) |
| B. PDF to attach in a reply | Familiar, but Kestrel never learns the answer; Won stays manual. | No |
| C. Proposal text pasted into the reply composer | Least work, same problem as B, and no price record. | No |

## Design

### Data (`public.proposals`, migration 20261208a)

| Column | Notes |
|---|---|
| id uuid pk, team_id → teams, lead_id → leads (on delete cascade), service_id → offer_profiles (on delete set null) | |
| title text (1–120), problem, plan, timeline text (≤ 2000 each), deliverables jsonb array of strings (≤ 12 items, ≤ 200 chars each) | the five parts of the page |
| price numeric(12,2) null (0–100,000,000), currency char(3) default 'USD' | required before a link is made |
| status text: draft / sent / accepted / withdrawn | |
| token text unique, 64 hex chars from `gen_random_bytes(32)`, made when first sent | the link secret |
| created_by, created_at, updated_at, sent_at, accepted_at, accepted_name (2–80 chars) | |

RLS: team members read their team's rows; nobody writes the table directly. All writes go through RPCs:

- `save_proposal(p_id, lead, service, title, problem, plan, deliverables, timeline, price, currency)` → id. Creates or
  updates a draft or sent proposal; refuses accepted ones. Checks `can_edit(team)` and that the lead is in that team.
- `send_proposal(p_id)` → token. Needs a price; makes the token once; status → sent.
- `withdraw_proposal(p_id)` → status withdrawn (not for accepted ones).
- `proposal_public(p_token)` (anon + authenticated) → only: team name, lead name, title, problem, plan, deliverables,
  timeline, price, currency, status, accepted_name, accepted_at. Nothing for drafts or unknown tokens.
- `accept_proposal(p_token, p_name)` (anon + authenticated) → sets accepted (only from sent, once), then saves the lead
  result Won with the price and currency in the same JSON shape as `set_lead_result` (database 058), and updates the
  newest `campaign_leads.stage` to won. Shared logic goes in one internal function used by both, so they never differ.

### AI draft

New task `proposal` in `tasks.ts` (talon slot, 30 s, 1 retry, fallback nest, 1800 tokens), counted like the other paid
AI actions in `plans.ts`. `/api/ai` with `task: "proposal", lead: <id>` loads, server-side: the lead (name, category,
location, website description, research/evidence in `data`), its matched service (`matched_service_id`, else the
team's first active service; the user can switch service in the editor), `team_about` (about, proof, tone, avoid), and
the lead's latest reply text if any. It returns `{ title, problem, plan, deliverables[], timeline }` as JSON. The prompt
says: use only these facts, no prices or numbers that are not in the input, no invented clients or results, plain short
sentences, the team's tone. If the AI fails, the editor opens empty with the error shown; the user can still write.

### In the app

- **Lead panel** (`lead-panel.tsx`): a new block **Proposal** after Email history. No proposal: "Write proposal"
  button. Otherwise the latest proposal: title, price, state pill (Draft gray, Sent blue, Accepted green, Withdrawn gray)
  and buttons Edit / Copy link / Withdraw. Older ones listed below in one line each.
- **Proposal editor**: the existing side-panel pattern. Fields: Service (select), Title, The problem, What we'll do,
  What you get (one line per item), Timeline, Price + Currency (USD, EUR, GBP, BDT, AUD, CAD, INR). Buttons: Draft with
  Kestrel AI, Save, Get link (saves, sends, copies the link). Accepted proposals open read-only.
- Demo mode (logged out + `KESTREL_ALLOW_DEMO`): the button shows the usual "needs a signed-in team" toast. No sample
  proposals.

### Public page `/p/[token]`

Server component, `robots: noindex`, calls `proposal_public`. Layout as in Affan's approved sketch: business name, "Proposal
for <lead>", then The problem / What we'll do / What you get / Timeline / Price, then "Your name" input and Accept.
After Accept: "Accepted by <name> on <date>. <Business> will be in touch." Withdrawn or unknown token: "This proposal
is no longer available." Accept is a POST from the page (server action or route) so link scanners never accept.

### Alert

Step 1 shows the acceptance in Kestrel: the lead is Won on the Pipeline and the Proposal block says "Accepted by <name>,
<date>". Email alerts are a later step (non-goal here). *(My call: Kestrel has no team email notifications yet.)*

## Builder's calls (decided by Claude, Affan can change them)

- Several proposals per lead are allowed; the panel shows the newest first.
- A sent proposal can still be edited until accepted (the link shows the latest text). Accepted ones are locked.
- Currency list above; default USD (matches today's Won dialog).
- The client's IP is not stored (privacy); name and time are.
- `reply_suggest` in `/api/ai` falls back to a made-up sample reply when no text is sent. Fixed in this work: it now
  requires the reply text (zero fake data).

## Tests

- Unit: proposal validation helpers (price, currency, deliverables) and AI output parsing.
- Staging, real data: a script signs in as the staging test user, saves and sends a proposal on a staging lead, opens
  `/p/<token>` signed out, accepts, then checks the lead's result is Won with the price, and that a second accept,
  a draft token and a random token all fail. Run in a real browser (Playwright, Brave), no route mocks.
- `npm run test:unit`, `tsc`, eslint, `check:ui`.
