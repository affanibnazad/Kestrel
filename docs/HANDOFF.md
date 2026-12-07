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
| Live database | Supabase `psocpxaphnfgbxpnkonk`. Never touched by an AI (AGENTS.md). |
| Staging database | Supabase `xjqtgvhnbyepfinqonzm` |
| Hosting | Vercel project `kestrel`, team `norven-studio`, region `dub1` |
| Migrations | `supabase/migrations/`. Which ran where: `supabase/applied-migrations.json` |
| Extension zip | Not in this repo. Release data: `src/lib/extension-release.json` |

## How a change ships

| # | Step | Who | Notes |
|---|---|---|---|
| 1 | Build on a `claude/*` branch | Claude | Never on `main`. |
| 2 | Test on staging | Claude | Real staging data. Dark, light, phone width. `npm run dev:staging`. |
| 3 | Run the migration on **staging** | Affan | `node scripts/run-sql.mjs --staging supabase/migrations/<file>.sql`. Only if the PR has a migration. |
| 4 | Run the migration on **live** | Affan | `node scripts/run-sql.mjs supabase/migrations/<file>.sql`. Before the merge, because the code deploys right after it. So migrations must be additive. |
| 5 | Commit `supabase/applied-migrations.json` | Claude or Affan | `run-sql.mjs` writes it. CI fails the PR until it has a `live` entry for every migration. |
| 6 | CI green | GitHub | `checks.yml`: migration guard, extension release data, route types, type check, lint, `check:ui`, unit tests. `e2e-staging.yml`: see "Open items". |
| 7 | OK to merge and deploy | Affan | One OK covers both. |
| 8 | Merge, then deploy `main` | Claude | Vercel CLI from a clean clone of `main` (see below). There is no automatic deploy on merge. |
| 9 | Live check | Claude | `npm run check:live -- --css <new classes>` and the Vercel runtime-error list. |

**Deploy: `bash scripts/deploy-vercel.sh`** (rewritten 7 Dec). It clones `main` into a temp folder, stops if a migration is not recorded as run on live, deploys with `npx vercel@65.4.0 deploy --prod`, and runs the live check. It never changes Vercel's environment variables. The old version copied Supabase settings from `.env.local` into production, and the Mac's `.env.local` points to **staging**.

New migration files are named `YYYYMMDDx_name.sql`. A migration that has run is never edited (CI checks its SHA-256). Write a new one.

## What is built

| Area | State |
|---|---|
| Service catalog, research, evidence | Built. |
| Service Matching steps 1 to 7 | Built (PRs 62 to 66, 68, 69; fix in 72). Rule check before AI, ranked matches per service, emails written for the matched service, Opportunity report card, approval queue, `{{OBSERVATION}}` and `{{EVIDENCE_QUOTE}}` merge fields. |
| UI redesign U0 to U5 | Done (U5 last, PR 61). Plan: `docs/UI_REDESIGN_PLAN.md`. |
| Campaigns, sending, Replies, Pipeline | Built. |
| Release guards (PR 73) | Migration guard, staging e2e workflow, versioned extension release. |

## What is not built

| Area | State |
|---|---|
| Lead discovery in the app | Not built. Leads come in by CSV or the Chrome extension. |
| Anything after a reply | Not built: reply to pipeline routing, proposals, onboarding, project tracking. |
| Autopilot | Parked. Code stays; the nav is hidden and `/app?view=autopilot` goes to Home. |
| Standalone Kestrel AI chat | Parked in `parked/kestrel-ai-chat/`. |

## Open items (as of 7 Dec)

| Item | What to do |
|---|---|
| Live runs PR 72 (`3595f76`). PR 73 is merged, deploy in progress. | Check: Vercel deployments for project `kestrel`, target production. Compare the commit to `main`. |
| Staging e2e skips | `e2e-staging.yml` passes with a warning until its secrets are set (list in the workflow file). Until then nothing tests sign-in → send → reply automatically. |
| 98 old migrations are a `baseline` | Marked as run on live without proof. `scripts/check-migrations.sql` only probes 075 to 088. 001 to 074 and the dated files are unchecked. |
| Extension source | Not in this repo. `extension-release.json` has no `sha256` or `source`, so the download has no hash check yet. Site serves 2.9.4. Where the source lives: ask Affan. |
| Merged branches | About 100 merged remote branches were never deleted. Deleting them needs Affan's OK. |

## Commands

| What | Command |
|---|---|
| Unit tests | `npm run test:unit` |
| All CI checks locally | see the steps in `.github/workflows/checks.yml` |
| Staging scripts (need `.env.staging.local`) | `npm run test:full`, `npm run preflight:staging` |
| Live check after deploy | `npm run check:live` |

Do not write test counts, file counts or table counts into docs. Run the command instead.
