# Proposals (Step 1) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** From a lead, write a proposal with Kestrel AI, share a link, and let the client accept it so the lead becomes Won with the price.

**Architecture:** One table `proposals` written only through security-definer RPCs; a pure helper module shared by the editor, the API and tests; a new AI task `proposal`; a public server-rendered page `/p/[token]` with a POST accept; a Proposal block and editor in the lead panel.

**Tech Stack:** Next.js 16 (read `node_modules/next/dist/docs/` before writing route/page code), Supabase Postgres + RLS, `runAiTask` (`src/lib/ai-router`), node:test via `npm run test:unit`, Playwright (Brave) for the staging check.

**Spec:** `docs/superpowers/specs/2026-12-08-proposals-design.md`

## Global Constraints

- Price is only ever typed by the user; AI output never contains a price field and the prompt forbids numbers not in the input.
- Currencies: `USD, EUR, GBP, BDT, AUD, CAD, INR`; default `USD`. Price 0–100,000,000, 2 decimals.
- Text limits: title 1–120; problem, plan, timeline ≤ 2000; deliverables ≤ 12 items, each ≤ 200; accepted_name 2–80.
- Token: 64 hex chars from `encode(gen_random_bytes(32), 'hex')`.
- Status values: `draft`, `sent`, `accepted`, `withdrawn`.
- Won result JSON identical to `set_lead_result` (058): `{stage:'won', value, currency, at, by}` (by = null when the client accepts).
- Design rules page-rules/00: SF Pro, buttons `border-radius: 9999px`, flat 1px borders, no shadows, single outer outline inputs.
- Migrations run on staging only (scratchpad `pgmod/run-staging.mjs`); live needs Affan's OK. Record with `scripts/migrations-lib.mjs` `recordRun(file, "staging")`.
- No mocks or route intercepts in tests; staging data only.

## Review Focus

1. Accept clicked twice / by two people at once → only the first counts; second sees "already accepted". (Task 1: `accept twice` test.)
2. Proposal edited or withdrawn after sending → link shows latest text; withdrawn link shows "no longer available"; accepted is locked. (Task 1 tests.)
3. A lead deleted after sending → link shows "no longer available", no error page. (Task 1: cascade test.)
4. AI returns junk / a price-like field / times out → editor still opens, fields from `parseProposalDraft` only, error shown. (Task 2 tests.)
5. A member of another team calling `save_proposal` with someone else's lead or proposal id → refused. (Task 1 test.)

---

### Task 1: Database (`20261208a_proposals.sql`)

**Files:**
- Create: `supabase/migrations/20261208a_proposals.sql`
- Modify: `supabase/applied-migrations.json` (via recordRun)
- Test: `scripts/verify-proposals-db.mjs` (staging, signed in as STAGING_TEST user via supabase-js password sign-in, anon client for public calls)

**Interfaces:**
- Produces RPCs: `save_proposal(p_id uuid, p_lead uuid, p_service uuid, p_title text, p_problem text, p_plan text, p_deliverables jsonb, p_timeline text, p_price numeric, p_currency text) → uuid`; `send_proposal(p_id uuid) → text` (token); `withdraw_proposal(p_id uuid) → void`; `proposal_public(p_token text) → json` (keys: team, lead, title, problem, plan, deliverables, timeline, price, currency, status, accepted_name, accepted_at; null for unknown/draft/withdrawn-with-lead-gone); `accept_proposal(p_token text, p_name text) → json {ok, status}`.
- Internal: `_lead_result_won(p_lead uuid, p_value numeric, p_currency text, p_by uuid)` used by `accept_proposal`; `set_lead_result` is not edited (058 has run).

- [ ] Step 1: Write `verify-proposals-db.mjs` with checks: save draft → `proposal_public(random)` null; send without price → error "price"; send with price → 64-hex token; public returns title/price, no lead email; edit after send → public shows new title; accept with name "A" → ok; lead `data.result` = `{stage:'won', value:1200, currency:'USD'}`; accept again → `{ok:false,status:'accepted'}`; save on accepted → error; withdraw on a second proposal → public status `withdrawn`; save with another team's lead id → error. Cleans up its own rows.
- [ ] Step 2: Run it against staging: fails (functions missing).
- [ ] Step 3: Write the migration: table + checks above, RLS select for team members (`is_member(team_id)` as other tables do), no insert/update/delete grants, the RPCs, grants (`proposal_public`, `accept_proposal` to anon+authenticated; others authenticated), `notify pgrst, 'reload schema'`. `accept_proposal` uses `select … for update` on the proposal.
- [ ] Step 4: Run migration on staging; record run; rerun the script: all pass.
- [ ] Step 5: Commit.

### Task 2: Pure helpers + AI draft

**Files:**
- Create: `src/lib/proposals.ts`
- Modify: `src/lib/ai-router/tasks.ts` (add `proposal`: talon, 30_000, retries 1, fallback nest, maxTokens 1800, maxConcurrent 3), `src/lib/plans.ts` comment list, `src/app/api/ai/route.ts` (task `proposal`; `reply_suggest` returns 400 "No reply text." when text missing)
- Test: `tests/proposals.test.mjs`

**Interfaces:**
- Produces: `CURRENCIES: readonly string[]`; `type ProposalFields = { title: string; problem: string; plan: string; deliverables: string[]; timeline: string }`; `parseProposalDraft(raw: unknown): ProposalFields` (trims, enforces limits, drops unknown keys, never returns price); `checkProposal(f: ProposalFields & { price: number | null; currency: string }, forSend: boolean): string | null` (error text or null); `formatPrice(value: number, currency: string): string` (Intl, e.g. `$1,200.00`); `proposalPrompt(input: { lead; service; about; reply: string | null }): { system: string; user: string }`.
- Route: `POST /api/ai {task:"proposal", lead:<uuid>, service?:<uuid>}` → `{ok:true, data: ProposalFields}` or `{error}`.

- [ ] Step 1: Tests: `parseProposalDraft({title:"x".repeat(200), price:5, deliverables:["a",""," b "]})` → title length 120, no `price` key, deliverables `["a","b"]`; non-object → all empty; `checkProposal(…, true)` with price null → "Add a price."; currency "usd1" → "Pick a currency."; `formatPrice(1200,"USD")` → "$1,200.00"; `proposalPrompt` user text contains the service deliverables and lead name and system text contains "Never write a price".
- [ ] Step 2: Run `npm run test:unit`: fails.
- [ ] Step 3: Implement `src/lib/proposals.ts`, the task config and the route branch (server loads lead incl. `data`, matched service or `service` param or first active service, `team_about`, newest `mail_replies` snippet with kind 'reply' for that lead's campaign_leads).
- [ ] Step 4: `npm run test:unit`, `npx tsc --noEmit -p .`: pass.
- [ ] Step 5: Commit.

### Task 3: Public page `/p/[token]`

**Files:**
- Create: `src/app/p/[token]/page.tsx` (server, noindex, reads `proposal_public` with the anon server client), `src/app/p/[token]/accept-form.tsx` (client form posting to the route), `src/app/api/proposals/accept/route.ts` (POST `{token,name}` → `accept_proposal`; same-origin check like `src/lib/billing/same-origin.ts`)
- Modify: `src/app/globals.css` (proposal page classes, light Kestrel look, rules above)

**Interfaces:** Consumes `proposal_public`, `accept_proposal`, `formatPrice`.

- [ ] Step 1: Build page states: sent (form), accepted ("Accepted by <name> on <date>. <team> will be in touch."), missing/withdrawn ("This proposal is no longer available.").
- [ ] Step 2: Manual staging check in the Browser pane with a token from Task 1's script: three states render, Accept moves to accepted state; `check:ui` passes.
- [ ] Step 3: Commit.

### Task 4: In-app Proposal block and editor

**Files:**
- Create: `src/app/app/proposal-editor.tsx`
- Modify: `src/app/app/lead-panel.tsx` (block "Proposal" after Email history), `page-rules/02-leads-and-pipeline-page.md` (Proposal section)

**Interfaces:** Consumes RPCs from Task 1, `/api/ai` task from Task 2, helpers from Task 2. Reads `proposals` rows for the lead (newest first) with the browser client.

- [ ] Step 1: Block: none → "Write proposal"; else newest with title, `formatPrice`, state pill (Draft gray `#8A8A8A`, Sent blue `#3B82F6`, Accepted green `#16A34A`, Withdrawn gray) and Edit / Copy link / Withdraw; older ones one line each. Demo → toast "This needs a signed-in team."
- [ ] Step 2: Editor side panel: Service select, Title, The problem, What we'll do, What you get (one per line), Timeline, Price + Currency; buttons Draft with Kestrel AI / Save / Get link (save → send → copy `${origin}/p/${token}`); accepted opens read-only; errors from `checkProposal` shown inline.
- [ ] Step 3: Check in all four themes in the Browser pane on staging; `check:ui`, eslint, tsc pass.
- [ ] Step 4: Commit.

### Task 5: End-to-end on staging + docs

**Files:**
- Create: `scripts/verify-proposals-e2e.mjs` (Brave via Playwright, signed-in staging test user: open a staging lead, Draft with Kestrel AI, type price 1200 USD, Get link; open link in a fresh signed-out context, type name, Accept; back in app: lead on Pipeline Won with $1,200)
- Modify: `docs/PROGRESS.md`, `docs/HANDOFF.md` (what is built; migration 20261208a staging only)

- [ ] Step 1: Run the script: passes; screenshots saved outside the repo.
- [ ] Step 2: `npm run test:unit`, tsc, eslint, `check:ui`.
- [ ] Step 3: Commit, push, open PR (merge/deploy/live migration need Affan's OK).
