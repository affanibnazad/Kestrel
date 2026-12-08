# Kestrel handoff

Read this first if you are a new session. Then read `AGENTS.md` (it wins over this file) and `docs/RELEASE_PROCESS.md`.

Last checked against the code: 7 Dec 2026. Anything marked *as of 7 Dec* goes stale. Check it with the command next to it before you act on it.

## What Kestrel is

A web app by Norven Studio. It researches business leads, matches each lead to a service the user sells, writes personal outreach emails, sends them, and shows replies. Next.js + Supabase. Live at https://kestrelleads.com.

## Where things live

| What | Where |
|---|---|
| Code | GitHub `affanibnazad/Kestrel`, branch `main` |
| Affan's Mac folder | `/Users/affanibnazad/Documents/Antigravity/Kestrel` |
| Live database | Supabase `psocpxaphnfgbxpnkonk` (kestrel-eu). No scripts or CLI against it from an AI (AGENTS.md). |
| Staging database | Supabase `xjqtgvhnbyepfinqonzm` (kestrel-staging). No custom SMTP, so its email templates can't be edited and its mailer only sends to team addresses. |
| Hosting | Vercel project `kestrel`, team `norven-studio`, region `dub1`. **Not connected to GitHub**: merging deploys nothing. |
| Migrations | `supabase/migrations/`. Which ran where: `supabase/applied-migrations.json` |
| Extension source | `extension/` (since PR 78). Release data: `src/lib/extension-release.json`. Zip served from the live Supabase bucket `downloads`. |

## How a change ships

| # | Step | Who | Notes |
|---|---|---|---|
| 1 | Build on a `claude/*` branch | Claude | Never on `main`. |
| 2 | Test on staging | Claude | `npm run dev:staging`. Real staging data. Dark, light, phone width. |
| 3 | Run the migration on **staging** | Affan, or Claude with his OK | `node scripts/run-sql.mjs --staging supabase/migrations/<file>.sql`. Only if the PR has a migration. |
| 4 | Run the migration on **live** | Affan, or Claude with his OK per migration | `node scripts/run-sql.mjs supabase/migrations/<file>.sql`, before the merge (code deploys right after, so migrations must be additive). On 7 Dec Claude ran 084, 20261207b and 20261207c on live by pasting them into the Supabase SQL Editor in the Claude app's browser, each with Affan's OK. That skips `run-sql.mjs`, so the manifest entry must then be added by hand in a PR. |
| 5 | Commit `supabase/applied-migrations.json` | Claude or Affan | CI fails the PR until every migration has a `live` entry. |
| 6 | CI green | GitHub | `checks.yml`: migration guard, extension release data, route types, type check, lint, `check:ui`, unit tests. `e2e-staging.yml`: skips until its secrets exist (see open items). |
| 7 | OK to merge and deploy | Affan | One OK covers both. |
| 8 | Merge | Claude | Squash merge. Branches auto-delete on merge. |
| 9 | Deploy `main` | **Affan** | `bash scripts/deploy-vercel.sh` on the Mac. See below. |
| 10 | Live check | Claude | The script runs `check:live`; then look at Vercel runtime errors. |

**Deploy: `bash scripts/deploy-vercel.sh`.** It clones `main` into a temp folder, stops if a migration is not recorded as run on live, deploys with `npx vercel@65.4.0 deploy --prod`, and runs the live check. It never touches Vercel's environment variables (the old version copied the Mac's `.env.local`, which points to **staging**, into production; never bring that back).

**Claude Code auto mode on the Mac blocks Claude from running this script or `vercel deploy --prod`.** It worked once through a Remote Control session and was then blocked several times, even with Affan's typed OK. So Affan runs the deploy himself. The Vercel MCP `create_deployment` with a git source hits GitHub's rate limit (429), because the project has no Git link.

New migration files are named `YYYYMMDDx_name.sql`. A migration that has run is never edited (CI checks its SHA-256). Write a new one.

## What happened on 7 Dec 2026 (PRs 73 to 88)

| PR | What | State |
|---|---|---|
| 73 | Migration guard, staging e2e workflow, versioned extension release data | Merged, live |
| 74 | Rewrote stale handoff docs | Merged |
| 75 | Safe `deploy-vercel.sh` (main only, never touches Vercel env) | Merged |
| 76 | Find leads: Google Maps search in the app (team's own Places key) | **Open, optional.** Affan: the extension is the main lead source. Needs migration 20261207a; never tested with a real key. Places ToS: only `place_id` may be stored long-term. |
| 77 | `scripts/probe-migrations.sql`, read-only probe of which migrations are on live | Merged |
| 78 | Extension source in `extension/` (2.9.4 verbatim) | Merged |
| 79 | `pack-extension.mjs --store` + `docs/CHROME_WEB_STORE.md` | Merged. **Not used**: Affan decided no Chrome Web Store for now. The extension is a website download for signed-in users only. |
| 80 | Extension 2.10.0: opens the Maps business page for leads with no website | Merged |
| 81 | Site download 2.10.0 | Merged, superseded by 87 |
| 82, 83 | Probe false alarms fixed; 084 recorded as run on live | Merged. All migrations on main are now on live (probe 7 Dec). |
| 84 | Extension 2.10.1: generic job words, 11 Companies House presets, with-website/with-email counts in search progress (migration 20261207b, on staging + live) | Merged, live |
| 85 | Payments rebuild: own billing layer, Paddle cards, bKash | Merged. |
| 86 | Email+password and username+password login, forgot password, `/reset-password` (migration 20261207c_usernames, on staging + live). Live Supabase "Reset password" email template replaced with `supabase/emails/reset-password.html`. | Merged, live |
| 87 | Site download 2.10.1 | Merged, live (download verified: exact size and SHA-256) |
| 88 | Settings → General shows the account, username/password forms and **Log out** (Log out was only on an unlinked profile page) | Merged, **not deployed yet** as of 14:25 UTC |

Live at 14:16 UTC 7 Dec: `main` at `ad0d31a` (PRs up to 87), deployed by Affan. Check what's live now: Vercel deployments for project `kestrel`, target production, and compare the commit to `main`.

## Extension release flow

1. Change `extension/`, bump the version in `extension/manifest.json`.
2. `node scripts/pack-extension.mjs` builds `Kestrel-extension-<version>.zip` in the repo root.
3. Upload it to the private bucket `downloads`: `node scripts/release-extension.mjs [--staging] <zip> --source affanibnazad/Kestrel@<commit>` (needs `.supabase-token`; on live it also writes `src/lib/extension-release.json`). On 7 Dec there was no token, so **Affan uploaded the zip by hand** in the Supabase dashboard and Claude wrote `extension-release.json` in a PR.
4. Merge the release PR, deploy, then check the signed-in download at `/app/download/extension` matches the SHA-256 (the site refuses a zip whose SHA-256 doesn't match).

Current: 2.10.2 (`a3bddf70…138976`, 437,481 bytes; safer website reading). 2.10.1 was `10276d49…a6b7f`. Not yet run end to end on real Google Maps by a user.

## What is built

| Area | State |
|---|---|
| Service catalog, research, evidence | Built. |
| Service Matching steps 1 to 7 | Built (PRs 62 to 69, fix in 72). |
| UI redesign U0 to U5 | Done. Plan: `docs/UI_REDESIGN_PLAN.md`. |
| Campaigns, sending, Replies, Pipeline | Built. |
| Login | Email link, Google, email+password, username+password, forgot password. |
| Lead sources | CSV and the Chrome extension (main). In-app Maps search is PR 76, unmerged. |
| Proposals step 1 | Branch `claude/proposals` (8 Dec), not merged. Lead panel → Proposal → Kestrel AI draft, price typed by a person, Get link; client accepts at `/p/<token>`; the lead moves to Won with the price. Migrations 20261208a and 20261208b ran on **staging only**. Checks: `scripts/verify-proposals-db.mjs`, `scripts/verify-proposals-e2e.mjs` (both staging). Page rules: `page-rules/02-leads-and-pipeline-page.md` §4. |

## What is not built

| Area | State |
|---|---|
| Real payments | Paddle (cards) + bKash are built; Paddle **live** needs Paddle's website approval and Affan's live keys. Offers and creator codes discount card checkouts (branch `claude/paddle-discounts`, 8 Dec, migration 20261208d on staging only). Not done: bKash discounts, bKash email reminders, dropping the old `ls_*` columns and Lemon functions. |
| Anything after a reply | Reply to pipeline routing, onboarding, project tracking. (The accepted-proposal email is on `claude/proposal-accept-alert`.) (Proposals step 1 is built, see above.) |
| Autopilot | Parked. Nav hidden; `/app?view=autopilot` goes to Home. |
| Standalone Kestrel AI chat | Parked in `parked/kestrel-ai-chat/`. |

## Open items (as of 7 Dec)

| Item | What to do |
|---|---|
| Proposals live (8 Dec) | With Affan's OK: run 20261208a then 20261208b on live, record them in `supabase/applied-migrations.json`, merge the proposals PR, deploy. The staging test team's AI key (Groq) hit `rate_limited` often on 8 Dec; the e2e script waits and retries, and says "skip" for the AI step if Groq never answers. |
| Website back, no trial, periwinkle (9 Dec) | Branch `claude/website-back`, migration `20261209a` (new teams get no trial time; the 15 trial teams keep theirs). Staging: applied, `scripts/verify-no-trial.mjs` 4/4, `scripts/verify-website.mjs` 12/12, proof in `docs/ui-proof/website-back/`. Live: 20261209a run on 9 Dec by Claude in the Supabase SQL Editor with Affan's OK (default checked: `now()`) and recorded. Merged (PR 105) and deployed 9 Dec; live public pages checked, no Vercel runtime errors. Not checked on live: a new account landing on Choose a plan (test users are staging only). After deploy: open kestrelleads.com signed out and signed in, and make one new test account to see Choose a plan. |
| Deploy PR 88 | Affan: `bash scripts/deploy-vercel.sh`. |
| Payments | Merged (PR 85). Paddle sandbox keys are in staging Owner → Payments. Discounts: `claude/paddle-discounts` — Kestrel adds the team's offer to the Paddle checkout as a one-off discount; nothing is made in Paddle. Check: `scripts/verify-paddle-discounts.mjs` (staging, real Paddle sandbox, 10/10 on 8 Dec). Details: `docs/PAYMENTS.md`. |
| bKash offers + reminders (8 Dec) | Branch `claude/bkash-offers-reminders`, migration `20261208e`. Staging: applied, `scripts/verify-bkash-offers.mjs` 17/17. Staging has no bKash or Resend keys, so no real bKash payment or email was made there. Live: run 20261208e (Affan clicks Run), merge, deploy. |
| bKash | Sandbox only. Live bKash needs a trade licence/TIN, which Affan probably doesn't have. bka.sh and paddle.com are unreachable from cloud and Mac sandboxes; test through a deployed app. |
| Proposal accepted email (8 Dec) | Branch `claude/proposal-accept-alert`, migration `20261208g`: when a client accepts, the person who made the proposal (else the team owner) gets an email, once. Staging: `scripts/verify-proposals-db.mjs` 28/28; no email sent there (no Resend key). Live: run 20261208g, merge, deploy. |
| Gmail inbox read timeouts (8 Dec) | Branch `claude/gmail-imap-timeouts`, migration `20261208f`: an inbox that failed to read waits 2, 4, 8, then 15 minutes before the next try, instead of every minute. Staging applied; `scripts/verify-mail-scan-backoff.mjs` 11/11. Live: run 20261208f, merge, deploy, then watch the inbox-read errors in Vercel for a few days. |
| Hosted Kestrel MCP (8 Dec) | Branch `claude/own-ai-mcp`, no migration. Staging: OAuth server ON (Authentication → OAuth Server, path `/oauth/consent`, dynamic registration ON); `scripts/verify-hosted-mcp.mjs` passes. Live: Affan turns on the same OAuth server setting (Site URL must be `https://kestrelleads.com`), merge, deploy. Each check run leaves 3 test apps in staging Authentication → OAuth Apps. |
| Google Maps real test | Extension 2.10.1 Maps business-page lookups not yet proven on a real run. |
| Gmail restricted scope | OAuth uses `https://mail.google.com/` (restricted): needs Google verification and a yearly security assessment before public users. Kestrel's Google app status is unchecked. |
| Staging e2e secrets | Add the 7 GitHub secrets listed in `.github/workflows/e2e-staging.yml` (STAGING_SUPABASE_PUBLISHABLE_KEY, STAGING_SUPABASE_SERVICE_ROLE_KEY, STAGING_MAIL_SERVER_SECRET, STAGING_TEST_EMAIL, STAGING_TEST_PASSWORD, E2E_LEAD_EMAIL, E2E_LEAD_PASSWORD). Until then nothing tests sign-in → send → reply automatically. |
| Staging DB password | The last line of the Mac's `.env.staging.local` holds it in plain text and it was shown on screen. Rotate it in Supabase, then update the file. |
| Vercel not linked to GitHub | Every deploy is manual. Linking it would allow previews per PR, but must not auto-deploy prod without the release steps above. Affan's call. |
| Test campaign | A real send-and-reply test is pending: sign in to "AFFAN's team" (the active team) and send to an address Affan controls. The other team's trial ended 24 Nov, so it can't start campaigns. |
| Users | 15 teams on live, all on trial, no paying users (7 Dec). |
| Stale docs | `docs/SERVICE_MATCHING_PLAN.md`, `docs/STAGING_MIGRATIONS.md`. |

## Commands

| What | Command |
|---|---|
| Unit tests | `npm run test:unit` |
| All CI checks locally | see the steps in `.github/workflows/checks.yml` |
| Staging scripts (need `.env.staging.local`) | `npm run test:full`, `npm run preflight:staging` |
| Live check after deploy | `npm run check:live` |

Do not write test counts, file counts or table counts into docs. Run the command instead.
