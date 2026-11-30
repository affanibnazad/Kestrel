# Service Matching Engine & Opportunity Report — Build Plan

This plan covers two items from [`docs/KESTREL_GAP_ANALYSIS.md`](file:///Users/aryanrawat/Documents/Antigravity/Kestrel/docs/KESTREL_GAP_ANALYSIS.md):
- **Item G:** Service Matching Engine
- **Item H:** Opportunity Reports & Review Workflow

Every statement below is tagged:
- **`[SEEN IN CODE]`**: directly verified in repo files, SQL migrations, or staging DB reports.
- **`[ASSUMPTION]`**: product/architecture recommendation not yet built in code.

---

## 1. What Exists Now

[`docs/KESTREL_GAP_ANALYSIS.md`](file:///Users/aryanrawat/Documents/Antigravity/Kestrel/docs/KESTREL_GAP_ANALYSIS.md) (audited 22 Nov 2026) lists Items **G** and **H** as `PLANNED` **`[SEEN IN CODE]`**. Partial building blocks for **C**, **E**, **G**, and **H** already landed later in code and migrations, but several links are incomplete or disconnected **`[SEEN IN CODE]`**.

### Database & Migrations

| Piece | Current State | Evidence |
|---|---|---|
| Service Catalog columns on `offer_profiles` | Adds `service_type`, `deliverables`, `problems_solved`, `dream_outcome`, `time_to_result`, `client_effort`, `risk_reversal`, `first_step`, `buying_triggers`, `proof_ids`, `active`, plus UUID `id` backfill on `team_about.proof`. | [`20261123f_service_catalog.sql`](file:///Users/aryanrawat/Documents/Antigravity/Kestrel/supabase/migrations/20261123f_service_catalog.sql) **`[SEEN IN CODE]`** |
| Staging schema state for `20261123f` | **Not yet applied on staging** (`offer_profiles.service_type` fails with `42703`). | [`docs/STAGING_MIGRATIONS.md`](file:///Users/aryanrawat/Documents/Antigravity/Kestrel/docs/STAGING_MIGRATIONS.md) **`[SEEN IN CODE]`** |
| Opportunity & Matcher columns on `leads` | Adds `outreach_approved`, `outreach_approved_at`, `outreach_approved_by`, `matched_service_id`, `buying_trigger`, and two indexes. Applied on staging. | [`20261123g_opportunity_intelligence.sql`](file:///Users/aryanrawat/Documents/Antigravity/Kestrel/supabase/migrations/20261123g_opportunity_intelligence.sql) **`[SEEN IN CODE]`** |
| Worker RPCs (`ai_job_context`, `ai_job_save_lead`) | `ai_job_save_lead` saves `matched_service_id`, `buying_trigger`, and `outreach_approved`. However, `ai_job_context` selects only **1** `offer` row (`limit 1`), not all active services. | [`080_ai_worker_rpc.sql`](file:///Users/aryanrawat/Documents/Antigravity/Kestrel/supabase/migrations/080_ai_worker_rpc.sql) **`[SEEN IN CODE]`** |

### Backend Matching, Research & Writing

| Area | Current State | Evidence |
|---|---|---|
| Service Catalog UI | Form edits all catalog fields (`SERVICE_CATEGORIES`, deliverables, triggers, `proof_ids` chips, `active` toggle). Still has video agency copy in demo constants & placeholders. | [`src/app/app/about-view.tsx`](file:///Users/aryanrawat/Documents/Antigravity/Kestrel/src/app/app/about-view.tsx#L15-L68) **`[SEEN IN CODE]`** |
| Website Evidence Extraction | `researchSystem()` & `cleanResearch()` output structured `observations` (`fact`, `quote`, `url`), `hypotheses`, `unknowns`. Drops quotes not found in page text or with ungrounded numbers (`numbersNotInQuote`). | [`src/lib/ai.ts`](file:///Users/aryanrawat/Documents/Antigravity/Kestrel/src/lib/ai.ts#L156-L270) **`[SEEN IN CODE]`** |
| Multi-Service Scoring Prompt | `fitSystem()` and `FIT_SCHEMA` evaluate active catalog services and ask for `matched_service_id`, `matched_service_name`, `buying_trigger` — **only when `activeServices.length > 1`**. | [`src/lib/ai.ts`](file:///Users/aryanrawat/Documents/Antigravity/Kestrel/src/lib/ai.ts#L143-L155) **`[SEEN IN CODE]`** |
| Match Validation | `aiAnswer()` verifies `matched_service_id` is in `activeServices` (`active !== false`), replaces `matched_service_name` with the DB name, clears trigger if `verdict === "no"`, and preserves/revokes `outreach_approved`. | [`src/lib/lead-steps.ts`](file:///Users/aryanrawat/Documents/Antigravity/Kestrel/src/lib/lead-steps.ts#L223-L281) **`[SEEN IN CODE]`** |
| Deterministic Angle Picker | `pickAngle()` selects 1–2 principles (`timing`, `social_proof`, `reciprocity`, `evidence`) from trigger, linked `proof_ids`, `first_step`, and observations. | [`src/lib/angles.ts`](file:///Users/aryanrawat/Documents/Antigravity/Kestrel/src/lib/angles.ts#L21-L100) **`[SEEN IN CODE]`** |
| Hard Human Approval Gate | `aiOne()`, `/api/ai`, and `executeClaimedJob()` block email writing unless `outreach_approved === true` (`"Needs human review: approve opportunity report first"`). | [`src/lib/lead-steps.ts`](file:///Users/aryanrawat/Documents/Antigravity/Kestrel/src/lib/lead-steps.ts#L83-L87), [`src/lib/ai-jobs.ts`](file:///Users/aryanrawat/Documents/Antigravity/Kestrel/src/lib/ai-jobs.ts#L150-L152) **`[SEEN IN CODE]`** |

### UI & Review Surfaces

| Surface | Current State | Evidence |
|---|---|---|
| Lead Detail Opportunity Report Card | Renders Approval pill, Service Fit (`matched_service_name`), Buying Trigger (`⚡ ...`), Verified Observations (fact + quote), Hypotheses (`[Guess]`), Unknowns, and Approve/Revoke buttons. | [`src/app/app/lead-panel.tsx`](file:///Users/aryanrawat/Documents/Antigravity/Kestrel/src/app/app/lead-panel.tsx#L323-L466) **`[SEEN IN CODE]`** |
| Lead Brain Workflow | Has a `You approve` (`approve`) node in Zone 3 (`3 · Decide`) and shows pending count of unapproved `Good` leads in the sidebar nav badge. | [`src/app/app/lead-brain/graph.ts`](file:///Users/aryanrawat/Documents/Antigravity/Kestrel/src/app/app/lead-brain/graph.ts#L57-L88), [`src/app/app/shell.tsx`](file:///Users/aryanrawat/Documents/Antigravity/Kestrel/src/app/app/shell.tsx#L1072) **`[SEEN IN CODE]`** |
| Bulk Approval Helper | `shell.tsx` has `approveForOutreach(ids)` updating `outreach_approved`, `outreach_approved_at`, `outreach_approved_by`. | [`src/app/app/shell.tsx`](file:///Users/aryanrawat/Documents/Antigravity/Kestrel/src/app/app/shell.tsx#L805-L813) **`[SEEN IN CODE]`** |

---

## 2. What Is Missing vs Gap Analysis G and H

### Missing for Item G (Service Matching Engine)

1. **Background worker never runs multi-service matching `[SEEN IN CODE]`**  
   - `executeClaimedJob()` in [`src/lib/ai-jobs.ts`](file:///Users/aryanrawat/Documents/Antigravity/Kestrel/src/lib/ai-jobs.ts#L163) passes `[]` for `activeServices`.  
   - [`ai_job_context()`](file:///Users/aryanrawat/Documents/Antigravity/Kestrel/supabase/migrations/080_ai_worker_rpc.sql#L42-L50) returns only one `offer` (`limit 1`).  
   - Any batch of 5+ leads from Score and Write or Kestrel AI chat is queued (`enqueue`), so multi-service matching silently falls back to single-offer scoring.

2. **Single active service skips service-match tagging `[SEEN IN CODE]`**  
   - `fitSystem()` in [`src/lib/ai.ts`](file:///Users/aryanrawat/Documents/Antigravity/Kestrel/src/lib/ai.ts#L587) uses the catalog prompt only when `activeServices.length > 1`. With 1 active service, `matched_service_id` is not populated.

3. **Hardcoded agency fallback triggers in `/api/ai` `[SEEN IN CODE]`**  
   - [`src/app/api/ai/route.ts`](file:///Users/aryanrawat/Documents/Antigravity/Kestrel/src/app/api/ai/route.ts#L187) falls back to `o.name.includes("Web")` and `o.name.includes("Video")` when `buying_triggers` is empty. This violates the service-agnostic requirement in `docs/KESTREL_GAP_ANALYSIS.md`.

4. **Email writer uses chosen `offerId`, NOT `lead.matched_service_id` `[SEEN IN CODE]`**  
   - [`src/app/api/ai/route.ts`](file:///Users/aryanrawat/Documents/Antigravity/Kestrel/src/app/api/ai/route.ts#L174-L212) and [`src/lib/ai-jobs.ts`](file:///Users/aryanrawat/Documents/Antigravity/Kestrel/src/lib/ai-jobs.ts#L163) build one `emailSystem(offer, ...)` for the whole batch from `offerId`, ignoring each lead's `matched_service_id`.

5. **Catalog value fields are ignored during email writing `[SEEN IN CODE]`**  
   - `emailRules()` in [`src/lib/ai.ts`](file:///Users/aryanrawat/Documents/Antigravity/Kestrel/src/lib/ai.ts#L681-L716) reads `o.offer`, `o.customer`, `o.one_line`, `o.first_step`. It never receives `deliverables`, `problems_solved`, `dream_outcome`, `time_to_result`, `client_effort`, `risk_reversal`, or the full matched proof record (`title`, `result`, `link`).  
   - `pickAngle()` only emits a 1-line `chosenAngle.why` summary (`"Social proof: verified case study (...)"`), leaving the writer without the actual `proof.result` metric when `title` is used `[SEEN IN CODE]`.

6. **Per-service scores, disqualifiers, and secondary matches do not exist `[SEEN IN CODE]`**  
   - `leads.matched_service_id` stores a single UUID only ([`20261123g_opportunity_intelligence.sql`](file:///Users/aryanrawat/Documents/Antigravity/Kestrel/supabase/migrations/20261123g_opportunity_intelligence.sql#L28)). There is no storage for ranked candidate services (e.g., primary fit vs runner-up fit, why another service was disqualified, or confidence per service).

7. **Deterministic pre-scoring & CLI/MCP parity gaps `[SEEN IN CODE]`**  
   - `fitJob()` in [`src/lib/ai.ts`](file:///Users/aryanrawat/Documents/Antigravity/Kestrel/src/lib/ai.ts#L949-L955) only exports one `profile` for external CLI jobs.  
   - `agentPlan()` in [`src/lib/mcp-server.ts`](file:///Users/aryanrawat/Documents/Antigravity/Kestrel/src/lib/mcp-server.ts#L44) omits `voiceNotes` and `about`, and writes using one `offerId` instead of `lead.matched_service_id`.  
   - Zero unit tests in `tests/` verify multi-service `fitSystem`, hallucinated-ID rejection in `aiAnswer()`, or per-lead matched-service email writing `[SEEN IN CODE]`.

---

### Missing for Item H (Opportunity Reports & Review Workflow)

1. **"Next Actions" section missing from Opportunity Report `[SEEN IN CODE]`**  
   - `KESTREL_GAP_ANALYSIS.md` Item H defines Opportunity Reports as separating *Observations*, *Hypotheses*, *Unknowns*, and *Next Actions*.  
   - [`src/app/app/lead-panel.tsx`](file:///Users/aryanrawat/Documents/Antigravity/Kestrel/src/app/app/lead-panel.tsx#L323-L466) renders Observations, Hypotheses, and Unknowns, but has no **Next Actions** section (e.g., recommended pitch angle, `first_step` offer, missing contact warning, or draft trigger).

2. **`"Active Service"` fallback bug & no catalog join `[SEEN IN CODE]`**  
   - [`lead-panel.tsx`](file:///Users/aryanrawat/Documents/Antigravity/Kestrel/src/app/app/lead-panel.tsx#L348) prints literal `"Active Service"` when `lead.matched_service_id` is set on the row without `data.ai.matched_service_name`.

3. **No human override controls before approving `[SEEN IN CODE]`**  
   - A user cannot switch `matched_service_id`, edit/clear `buying_trigger`, or choose a custom `angle` inside the Opportunity Report before clicking **Approve for Outreach**.

4. **Boolean-only approval hides Reject vs Pending state `[SEEN IN CODE]`**  
   - `outreach_approved` is a single boolean (`false` mixes unreviewed leads with explicitly rejected opportunities), and there is no decline reason/note persisted `[SEEN IN CODE]`.

5. **Observation source links & research timestamp not shown `[SEEN IN CODE]`**  
   - `cleanResearch()` saves `url` on each observation and `at` on `research` ([`src/lib/ai.ts`](file:///Users/aryanrawat/Documents/Antigravity/Kestrel/src/lib/ai.ts#L44-L55)), but [`lead-panel.tsx`](file:///Users/aryanrawat/Documents/Antigravity/Kestrel/src/app/app/lead-panel.tsx#L373-L380) renders only `fact` and `quote`.

6. **No dedicated Opportunity Review Queue view `[SEEN IN CODE]`**  
   - Reviewing opportunities requires clicking rows one by one in Leads or opening `LeadPanel`. No focused split-view queue exists to approve/override/reject pending `Good` leads quickly `[ASSUMPTION]`.

7. **No dynamic evidence merge tokens in sequences `[SEEN IN CODE]`**  
   - `MERGE_FIELDS` in [`src/lib/sequence.ts`](file:///Users/aryanrawat/Documents/Antigravity/Kestrel/src/lib/sequence.ts#L43-L53) supports 9 fields (`FIRST_NAME`, `SUBJECT`, `ICEBREAKER`, `QUESTION`, `ONE_LINE`, `FOLLOW_UP`, `SENDER_NAME`, `BUSINESS`, `BOOKING_LINK`). None expose `{{OBSERVATION_1}}` or `{{EVIDENCE_QUOTE}}` directly.

8. **Inline hardcoded colors instead of design classes `[SEEN IN CODE]`**  
   - [`lead-panel.tsx`](file:///Users/aryanrawat/Documents/Antigravity/Kestrel/src/app/app/lead-panel.tsx#L324-L456) uses hardcoded inline styles including `#fff` on observation cards, instead of CSS variables/classes in `globals.css` compliant with light, dark, and auto themes.

---

## 3. Data Model Changes Needed

> Note: [`20261123f_service_catalog.sql`](file:///Users/aryanrawat/Documents/Antigravity/Kestrel/supabase/migrations/20261123f_service_catalog.sql) must first be applied on environments where it is missing (including staging, per [`docs/STAGING_MIGRATIONS.md`](file:///Users/aryanrawat/Documents/Antigravity/Kestrel/docs/STAGING_MIGRATIONS.md)) **`[SEEN IN CODE]`**.

All further schema changes should remain additive and backward-compatible **`[ASSUMPTION]`**:

| Target | Proposed Additive Change | Why | Status |
|---|---|---|---|
| `public.offer_profiles` | *(Existing in `20261123f`, run where missing)* Add `target_signals_structured` / `disqualifiers_list` later only if structured tag matching replaces free text. Current text fields already cover catalog descriptions. | Keeps existing 18+ call sites working without breakage. | Migration `20261123f` `[SEEN IN CODE]` / future tag normalization `[ASSUMPTION]` |
| `public.leads` | Add `opportunity_status text check (opportunity_status in ('pending','approved','rejected','needs_research')) default 'pending'`, `rejected_reason text check (length(rejected_reason) <= 300)`, `matched_service_override boolean not null default false`, `opportunity_matches jsonb not null default '[]'::jsonb` (or store ranked array inside `data.opportunity_matches` first to avoid new columns until settled). | Separates Pending vs Rejected without losing `outreach_approved` boolean compatibility; stores per-service fit breakdown & human override flag. | `[ASSUMPTION]` |
| `public.ai_job_context(...)` RPC | Extend returned JSON with `'active_services'` (all active `public.offer_profiles` rows for `p_team_id` ordered by `(id = ai.offer_id) desc, name`) and `'matched_service'` resolved from `lead.matched_service_id`. | Unblocks multi-service matching & per-lead service writing inside background `ai_jobs` workers (`>= 5` leads). | `[ASSUMPTION]` |
| `public.ai_job_save_lead(...)` RPC | Support saving `'matched_service_override'` or `'opportunity_status'` if added as columns; already validates `matched_service_id` belongs to `p_team_id`. | Preserves strict `mail_server_ok` + `team_id` security boundary. | [`080_ai_worker_rpc.sql`](file:///Users/aryanrawat/Documents/Antigravity/Kestrel/supabase/migrations/080_ai_worker_rpc.sql#L114-L130) `[SEEN IN CODE]` / extension `[ASSUMPTION]` |

---

## 4. Screens / UI Needed

All new and updated UI must obey [`AGENTS.md`](file:///Users/aryanrawat/Documents/Antigravity/Kestrel/AGENTS.md) and [`page-rules/00-design-system-and-theme-rules.md`](file:///Users/aryanrawat/Documents/Antigravity/Kestrel/page-rules/00-design-system-and-theme-rules.md): Apple SF Pro system stack, capsule toggles, `border-radius: 9999px` buttons, flat 1px borders (`box-shadow: none`), single-stroke inputs, and clean `light`, `dark`, and `auto` support `[SEEN IN CODE]`.

| Screen / Component | Purpose | Key Elements Needed | Source |
|---|---|---|---|
| **Service Catalog (`about-view.tsx`)** | Clean entry point for services. | Keep existing fields; clean remaining hardcoded video agency demo/placeholder copy to multi-industry neutral copy (`Docs/KESTREL_GAP_ANALYSIS.md` Stage A Task 2). Add clear "Active in matcher (N services)" summary indicator. | `[SEEN IN CODE]` + `[ASSUMPTION]` |
| **Opportunity Report Card (`lead-panel.tsx`)** | Full 4-part review card per lead. | Refactor inline styles into CSS classes supporting light/dark/auto; show real service name from `offer_profiles` join (fix `"Active Service"` fallback); make `obs.url` clickable + show research timestamp; add **Next Actions** block (recommended angle, linked `proof` result, `first_step` offer, missing email/contact check); add inline controls to override `matched_service_id`, edit `buying_trigger`, or mark **Decline / Reject** with optional reason. | `[ASSUMPTION]` |
| **Opportunity Review Queue (inside Leads / Lead Brain)** | Fast human gate before writing. | A filtered capsule view (`Needs Review` / `Approved` / `Rejected`) or split-pane queue listing `Good`/`Maybe` leads with a Service Fit pill, trigger summary, 1-click **Approve & Queue Write**, **Decline**, or **Next lead**. | `[ASSUMPTION]` |
| **Email & Angle Preview (`lead-panel.tsx` / Campaigns)** | Transparency before send. | Show which matched service & proof item informed the draft, plus support `{{OBSERVATION_1}}` / `{{EVIDENCE_QUOTE}}` preview in sequences if added to `sequence.ts`. | `[ASSUMPTION]` |

---

## 5. Recommended Build Order (7 PR-Sized Steps)

Each step is small enough for one focused PR and keeps tests passing at each stage **`[ASSUMPTION]`**.

1. **PR 1 — Sync Catalog Schema & Fix `/api/ai` Fallbacks (`Staging readiness + clean triggers`)**
   - Verify [`20261123f_service_catalog.sql`](file:///Users/aryanrawat/Documents/Antigravity/Kestrel/supabase/migrations/20261123f_service_catalog.sql) is applied across environments (Affan runs SQL on staging/live).
   - Remove hardcoded `"Web"` / `"Video"` fallback trigger strings in [`src/app/api/ai/route.ts`](file:///Users/aryanrawat/Documents/Antigravity/Kestrel/src/app/api/ai/route.ts#L187).
   - Update `fitSystem()` in [`src/lib/ai.ts`](file:///Users/aryanrawat/Documents/Antigravity/Kestrel/src/lib/ai.ts#L587) so `activeServices.length >= 1` still attaches explicit service ID/name cleanly, and scrub remaining hardcoded agency examples in [`src/app/app/about-view.tsx`](file:///Users/aryanrawat/Documents/Antigravity/Kestrel/src/app/app/about-view.tsx) & `ai.ts`.

2. **PR 2 — Multi-Service Matching in Background Worker (`ai_job_context` + `ai-jobs.ts`)**
   - New additive migration extending [`ai_job_context()`](file:///Users/aryanrawat/Documents/Antigravity/Kestrel/supabase/migrations/080_ai_worker_rpc.sql#L7-L93) to return `active_services` and `matched_service`.
   - Update [`src/lib/ai-jobs.ts`](file:///Users/aryanrawat/Documents/Antigravity/Kestrel/src/lib/ai-jobs.ts#L163) to forward `ctx.active_services` into `aiPlan("score", ...)` so queued scoring (`>= 5` leads) matches the interactive `/api/ai` matcher.
   - Add unit tests in a new test file under `tests/` covering multi-service validation in `aiAnswer()`, inactive/unknown ID rejection, and `executeClaimedJob()` with multiple active services.

3. **PR 3 — Ranked Candidate Matches & Per-Service Reasoning**
   - Extend `FIT_SCHEMA` & `cleanFit()` in [`src/lib/ai.ts`](file:///Users/aryanrawat/Documents/Antigravity/Kestrel/src/lib/ai.ts#L143-L155) with optional `candidate_matches` (`service_id`, `fit`, `why`, `disqualified_by`) stored in `data.ai.candidate_matches`.
   - Add deterministic pre-filter in `src/lib/` to avoid prompting obviously disqualified services (e.g. strict `bad` keyword / missing website checks) before AI calls, saving tokens.

4. **PR 4 — Per-Lead Matched Service & Full Catalog Context in Writer & MCP**
   - When `task === "emails"` runs on a batch in [`src/app/api/ai/route.ts`](file:///Users/aryanrawat/Documents/Antigravity/Kestrel/src/app/api/ai/route.ts), [`src/lib/ai-jobs.ts`](file:///Users/aryanrawat/Documents/Antigravity/Kestrel/src/lib/ai-jobs.ts), and [`src/lib/mcp-server.ts`](file:///Users/aryanrawat/Documents/Antigravity/Kestrel/src/lib/mcp-server.ts), look up `lead.matched_service_id` from `offer_profiles` first (falling back to the selected `offerId` only if unset).
   - Pass full matched proof (`title`, `result`, `link`) from `about.proof` matching `offer.proof_ids` and catalog value context (`problems_solved`, `dream_outcome`, `time_to_result`, `deliverables`, `risk_reversal`) into `pickAngle()` and `emailRules()`.

5. **PR 5 — Upgrade Opportunity Report UI in `lead-panel.tsx` (Item H)**
   - Move inline styles into `.dr-opp-*` CSS rules in `globals.css` verified in light, dark, and auto themes (flat 1px borders, pill buttons, SF Pro).
   - Resolve `matched_service_id` against loaded `offer_profiles` (eliminating `"Active Service"` placeholder).
   - Display observation `url` link and research timestamp, add the structured **Next Actions** block, and add human override controls (`Change service`, `Edit trigger`, `Decline / Reject` vs `Approve for Outreach`).

6. **PR 6 — Opportunity Review Queue Workflow (Staging-verified)**
   - Add an additive migration for `opportunity_status` (`pending`, `approved`, `rejected`) and `rejected_reason` on `public.leads` (safe to re-run, with `_rollback.sql`).
   - Add a fast **Opportunity Review** filter/queue in Leads (and link from Lead Brain's `You approve` node) supporting 1-click Approve & Queue Write or Reject, updating sidebar pending count accurately.

7. **PR 7 — Dynamic Evidence Tokens in Sequences (`sequence.ts` + Campaigns)**
   - Add `OBSERVATION_1` and `EVIDENCE_QUOTE` to `MERGE_FIELDS` and `renderStep()` in [`src/lib/sequence.ts`](file:///Users/aryanrawat/Documents/Antigravity/Kestrel/src/lib/sequence.ts#L43-L126), sourcing from verified `lead.research.observations[0]` only (never `hypotheses` or empty quotes).
   - Add unit tests confirming missing observations never leak raw `[OBSERVATION_1]` into sent emails (`emailStepsProblem` blocks unfilled placeholders).
