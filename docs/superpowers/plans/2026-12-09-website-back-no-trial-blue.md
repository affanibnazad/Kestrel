# Website back, no trial for new sign-ups, periwinkle blue: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** kestrelleads.com shows the full website with Sign in / Open app; new sign-ups get no free trial (account, then pay); periwinkle is the brand blue on the website and in the app.

**Architecture:** One additive migration changes the default of `teams.trial_ends_at` so new teams start inactive (existing rows untouched; `team_active`, `mcpAllowed` and the app lock already follow from it). The old home page from `~/Documents/Database/quarry-cloud` is brought back as `src/app/page.tsx` (its CSS and parts are still in this repo). Colour is token changes in `globals.css` / `tokens.css` plus the logo tile.

**Tech Stack:** Next.js 16.4.6 (read `node_modules/next/dist/docs/` before touching routing), Supabase Postgres, `node --test` unit tests, Playwright scripts against `npm run dev:staging`.

**Spec:** `docs/superpowers/specs/2026-12-08-website-back-no-trial-blue-design.md`

## Global Constraints

- Never run anything against live Supabase `psocpxaphnfgbxpnkonk`. Staging only (`.env.staging.local`, read from the main checkout `/Users/affanibnazad/Documents/Antigravity/Kestrel`).
- SF Pro only; every button `border-radius: 9999px`; no `box-shadow`, no `translateY` hover lifts; one outer outline on inputs.
- No made-up data on the website: no sample leads, counts, customers or quotes. Screenshots are real staging screens with names, emails and domains blurred.
- Colours: logo tile and large blue areas `#7EA5DE`; buttons, links, small blue text on light `#376DBE`; dark theme blue `#7EA5DE` with button text `#0F1F38`. Research `#0EA5A4`, fit `#8B5CF6`, warning `#D97706`, success `#16A34A`, failure `#DC2626`, neutral `#8A8A8A` unchanged.
- The 15 current trial teams keep their trial: the migration must not update existing rows.
- Copy: "Get started" (to `/signup`), "Sign in" (to `/login`), "Open app" (to `/app`), "Choose a plan". No "free trial" offer text anywhere a new visitor can read it.
- New migration file name: `supabase/migrations/20261209a_no_trial_new_teams.sql` (+ `_rollback.sql`). A run migration is never edited.
- Commit trailer: `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. A team created before the migration and still in its trial: still active after the migration (Task 1 script checks an existing trial team's `trial_ends_at` is unchanged).
2. A new sign-up who redeems an access code: app unlocks (Task 1 script grants access and checks `team_active` = true).
3. A person joining an existing team with `?team=CODE`: unaffected, no plan page forced on a member whose team is active (Task 3 test).
4. Signed-in visitor on `/`: sees the website with "Open app", is not redirected (Task 4 script).
5. Dark theme: periwinkle text and buttons pass WCAG AA on `#161616` / `#1B1B1B` (Task 6 contrast test).

---

### Task 1: No trial for new teams (migration)

**Files:**
- Create: `supabase/migrations/20261209a_no_trial_new_teams.sql`, `supabase/migrations/20261209a_no_trial_new_teams_rollback.sql`
- Create: `scripts/verify-no-trial.mjs` (staging only)
- Modify: `supabase/applied-migrations.json` (staging entry after it runs)

**Interfaces:** Produces: new `teams` rows get `trial_ends_at = now()` by default, so `team_active(team_id)` is false until `paid_until` or an `access_grants` row.

- [ ] **Step 1:** Write `scripts/verify-no-trial.mjs` (service-role client from `.env.staging.local`, pattern of `scripts/verify-proposals-db.mjs`). Checks: (a) create an auth user with sign-up metadata (no `team` code) → its team's `trial_ends_at` ≤ `created_at + 1 minute`; (b) `rpc team_active` for that team = false; (c) insert an `access_grants` row ending tomorrow → `team_active` = true; (d) an existing team with `trial_ends_at > now()` keeps the same value before/after; (e) cleanup deletes the test user and team. Prints `n/n passed`.
- [ ] **Step 2:** Run `node scripts/verify-no-trial.mjs` → expect (a) and (b) FAIL (default is still +7 days).
- [ ] **Step 3:** Migration body: `alter table public.teams alter column trial_ends_at set default now();` with a header comment (why, Affan 8 Dec, existing rows untouched). Rollback: `set default (now() + interval '7 days')`. First check that no function inserts `teams` with an explicit `trial_ends_at` (`001`, `003`, `010`, `036`); if one does, redefine it here.
- [ ] **Step 4:** With Affan's OK for staging SQL: `node scripts/run-sql.mjs --staging supabase/migrations/20261209a_no_trial_new_teams.sql`, then rerun the script → all pass. Add the `staging` entry (date + SHA-256) to `supabase/applied-migrations.json`.
- [ ] **Step 5:** Commit.

### Task 2: Trial wording becomes "Get started" / "Choose a plan"

**Files:**
- Modify: `src/lib/plans.ts` (comments on `mcpAllowed`; keep `TRIAL_DAYS` for existing trial teams' "days left"), `src/lib/mcp-server.ts`, `src/app/app/mcp-view.tsx` (comments), `src/lib/site.ts:27`, `src/lib/help.ts:29`, `src/app/signup/page.tsx`, `src/app/signup/form.tsx:100,145`, `src/app/login/form.tsx:83-84,128`, `src/app/pricing/page.tsx:10,15,25,45`, `src/app/creators/terms/page.tsx:23`, `src/lib/ai-router/run.ts:104`, `src/app/app/home-view.tsx:136`, `src/app/app/shell.tsx:1331,1992`
- Test: `tests/no-trial-copy.test.mjs`

- [ ] **Step 1:** Test `public copy offers no free trial`: reads the files above (except `plans.ts`, `shell.tsx`) and asserts none matches `/free trial|\d+-day trial|no card needed/i`; asserts `pricing/page.tsx` plan buttons link to `/signup?plan=` with text "Get started"; asserts `run.ts` `plan_needed` message is `"Your team has no active plan. Choose a plan to keep using AI."`.
- [ ] **Step 2:** `npm run test:unit` → new test FAILS.
- [ ] **Step 3:** Rewrite copy. Signup title "Create your Kestrel account", sub "Choose a plan after you sign up. Pay by card or bKash, or use an access code."; button "Create account". Login alt line "New to Kestrel? Get started" → `/signup`. Pricing hero/FAQ: plans start when you pay; access codes and creator codes still work. Shell demo banner button "Get started". Home-view step label "Choose a plan" with help "Pick the plan for your team to start using Kestrel." Help text: "The extension needs a Kestrel account with an active plan or access code." Creators terms: drop "plus the normal free trial".
- [ ] **Step 4:** `npm run test:unit` → PASS.
- [ ] **Step 5:** Commit.

### Task 3: New team lands on the plan page; neutral lock banner

**Files:**
- Modify: `src/app/app/shell.tsx` (~1366-1371 banner, account-load effect)
- Create: `src/lib/plan-gate.ts`; Test: `tests/plan-gate.test.mjs`

**Interfaces:** Produces `needsPlan(a: Pick<Account,"active"|"role"> | null, hasLock: boolean): boolean` and `shouldOpenPlan(a, hasLock: boolean, view: string, viewFromUrl: boolean): boolean`.

- [ ] **Step 1:** Tests: `needsPlan({active:false,role:"owner"}, false)` true; `needsPlan({active:true,…}, false)` false; `needsPlan({active:false,…}, true)` false (locked teams keep the lock band); `shouldOpenPlan(inactive owner, false, "home", false)` true; same with `viewFromUrl: true` false; inactive non-owner (member who joined by code) false; active member false.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement in `src/lib/plan-gate.ts`; in the shell, open the plan view once on load when `shouldOpenPlan` is true. Banner text: title "Choose a plan to use Kestrel", body "Kestrel is read-only until your team has a plan: you can still see and export your leads." / non-owner: "Ask your team owner to choose a plan." Button "Choose a plan" unchanged.
- [ ] **Step 4:** Run → PASS. **Step 5:** Commit.

### Task 4: Home page back at `/`, Sign in / Open app

**Files:**
- Modify: `src/app/page.tsx` (replace redirect), `src/components/site-header.tsx`, `src/proxy.ts` (only if `/` needs no change: confirm `/` is not redirected for signed-in users)
- Create: `scripts/verify-website.mjs` (Playwright against `http://localhost:3333`)
- Source: old page in `~/Documents/Database/quarry-cloud` (`git show HEAD:src/app/page.tsx`); approved mockup copy in scratch is the content reference: hero eyebrow "Outreach for agencies and B2B teams", h1 "Find the right clients. Faster.", lead "Kestrel finds businesses that need what you sell, matches each one to your service, writes a personal email, sends it, and brings the replies back.", steps Find / Match and write / Send and win, the six feature groups from the spec (Bring your own AI tagged "New"), Works with, FAQ, closing band "Ready to find better clients?".

**Interfaces:** Consumes screenshot paths from Task 5: `/site/leads.webp`, `/site/campaigns.webp`, `/site/replies.webp`, `/site/lead-panel.webp` (Task 4 can land first with these files present as the real images; do Task 5 before Step 4's run).

- [ ] **Step 1:** `scripts/verify-website.mjs`: logged out, GET `/` → status 200, final URL `/`, contains "Find the right clients", link "Sign in" → `/login`, link "Get started" → `/signup`, no text "free trial"; no `.facts` block and none of "Northlight", "245"; signed in as `STAGING_TEST_EMAIL` → `/` stays on `/` and header shows "Open app" → `/app`; `/app` logged out still redirects to `/login`; phone width 390: no horizontal scroll.
- [ ] **Step 2:** Run with `npm run dev:staging` up → FAIL (redirect).
- [ ] **Step 3:** Implement. Drop `AppPreview`, `Phone`, `ScrollTilt`, `FACTS`, and every tile with sample rows; use `<img>`s of the real screenshots with alt text naming the screen. Header: Sign in + Get started when signed out; Open app when signed in (browser Supabase client `auth.getUser()`, client-side after mount so the page stays static). Keep JSON-LD (Organization, SoftwareApplication, FAQPage) — no ratings or reviews. Footer link "Start free trial" → "Get started" (Task 2 covers `site.ts`).
- [ ] **Step 4:** Run → PASS. **Step 5:** Commit.

### Task 5: Real, blurred app screenshots

**Files:** Create `scripts/shoot-site-screens.mjs`; Create `public/site/leads.webp`, `campaigns.webp`, `replies.webp`, `lead-panel.webp`.

- [ ] **Step 1:** Script signs in to staging as `STAGING_TEST_EMAIL` at 1440×900, light theme, opens each view, applies `filter: blur(6px)` to every element showing a business name, person name, email address or domain (lead rows, lead panel header/contact block, campaign recipients, reply sender/subject/body), hides the cookie banner, saves webp (quality 85).
- [ ] **Step 2:** Run it, then open each image and check by eye that no readable name, email or domain remains and nothing is "demo"/synthetic. Re-run with tighter selectors if anything is readable.
- [ ] **Step 3:** Commit the script and images.

### Task 6: Periwinkle brand blue and logo

**Files:**
- Modify: `src/app/globals.css` (`--k-accent` line ~23 → `#376DBE`; `--mark-tile` ~61 → `#7EA5DE`; `--u-accent` ~81 → `#376DBE`; dark block ~183-220: `--k-accent: #7EA5DE`, `--u-accent: #7EA5DE`, `--u-accent-text: #0F1F38`; `--rp-blue`/`--cp-blue` light `#376DBE`, dark `#7EA5DE`), `src/styles/tokens.css` (`--ds-status-blue(-text)` same pair), primary button rules that hard-code near-black (`.hm-btn.primary` and any other primary class with `#111113` / `#1F1E1C` background) → `var(--u-accent)` / `var(--u-accent-text)`
- Modify: `src/components/ui.tsx` (`Mark` default tile = periwinkle via `--mark-tile`), the app shell's plain "K" logo → `Mark`, `src/app/icon.svg`, `public/brand/kestrel-blue.svg` check
- Modify docs: `AGENTS.md` palette, `docs/DESIGN.md` (lines 20, 38-39), `page-rules/00-design-system-and-theme-rules.md` (47-48): accent `#376DBE` / `#7EA5DE`, with "Affan, 9 Dec 2026, app B".
- Test: `tests/brand-colors.test.mjs`

- [ ] **Step 1:** Test with a WCAG contrast helper: `#376DBE` on `#FFFFFF` ≥ 4.5; `#FFFFFF` on `#376DBE` ≥ 4.5; `#7EA5DE` on `#161616` ≥ 4.5; `#0F1F38` on `#7EA5DE` ≥ 4.5; `globals.css` light `--k-accent` is `#376DBE` and `--mark-tile` is `#7EA5DE`; no `#3B82F6`, `#007AFF`, `#0A84FF` left in `globals.css` / `tokens.css` (case-insensitive) except `look.ts`'s optional "Blue" accent preset.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Change tokens, buttons, logo, docs. **Step 4:** Run → PASS; `npm run check:ui` passes.
- [ ] **Step 5:** Commit.

### Task 7: Full check on staging and PR

- [ ] **Step 1:** CI steps locally (`.github/workflows/checks.yml`): migration guard, route types, `npx tsc --noEmit`, `npm run lint`, `npm run check:ui`, `npm run test:unit`.
- [ ] **Step 2:** `npm run dev:staging`; `node scripts/verify-website.mjs`; `node scripts/verify-no-trial.mjs`.
- [ ] **Step 3:** By eye in light, dark, 390 px: `/`, `/features`, `/pricing`, `/login`, `/signup`, and app Home, Leads, Campaigns, Replies, Pipeline, Settings, Plan. Save proof screenshots to `docs/ui-proof/website-back/`.
- [ ] **Step 4:** Update `docs/HANDOFF.md` (open item: run `20261209a` on live with Affan's OK, then merge, deploy) and `docs/PROGRESS.md` after merge.
- [ ] **Step 5:** Push the branch and open the PR with the live steps. No merge, no deploy, no live SQL.
