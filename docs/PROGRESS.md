# Kestrel progress

What shipped, by pull request. Current state, open items and the ship flow are in `docs/HANDOFF.md`. Older history: `docs/archive/PROGRESS_LEGACY.md` and `git log`.

This file holds no test counts or file counts. They went stale every week. Run `npm run test:unit` for the real number.

## Shipped (newest first)

| PR | What | Date |
|---|---|---|
| 103 | Email to the team when a client accepts a proposal (`20261208g`) | 8 Dec |
| 102 | Inbox reads back off after failures (2, 4, 8, 15 minutes) so Gmail is not asked every minute (`20261208f`) | 8 Dec |
| 101 | bKash payments get the team's offer (lower taka amount); reminder emails 7 days and 1 day before a bKash plan ends (`20261208e`) | 8 Dec |
| 73 | Release guards: migration guard (`supabase/applied-migrations.json` + `scripts/check-migrations.mjs`), staging e2e workflow (skips until secrets are set), versioned extension release (`src/lib/extension-release.json`, `scripts/release-extension.mjs`) | 7 Dec |
| 72 | Fix: QC no longer holds every email that uses the evidence fields | 7 Dec |
| 71 | Inbox read timeouts logged as warnings, errors only after 3 in a row | 7 Dec |
| 70 | Page-rules for Email Accounts match the code | 7 Dec |
| 69 | Service Matching step 7: `{{OBSERVATION}}` and `{{EVIDENCE_QUOTE}}` merge fields | 7 Dec |
| 68 | Service Matching step 6: approval queue (To approve tab, approve mode in Review) | 7 Dec |
| 67 | Kestrel AI fix: carried-over lookup data keeps its untrusted-text mark | 7 Dec |
| 66 | Service Matching step 5: Opportunity report card | 4 Dec |
| 65 | Service Matching step 4: each email written for the lead's matched service | 4 Dec |
| 64 | Service Matching step 3: ranked matches per service, rule check before the AI | 4 Dec |
| 63 | Service Matching step 2: background scoring uses every active service | 4 Dec |
| 62 | Service Matching step 1: no service guessed from its name | 4 Dec |
| 61, 59 | UI redesign U5: Lead Brain | 4 Dec |
| 60 | Release process + `checks.yml` (CI on every PR) + `check:live` | 4 Dec |
| 56 to 58 | UI redesign U4: Owner pages | 3 Dec |
| 53 to 55 | UI redesign U3: Replies, Campaigns, Home | 3 Dec |
| 51, 52 | Dark theme is neutral charcoal; spacing pass | 3 Dec |

Dates are merge dates (2026). `git log --merges origin/main` has the full list.

## Not built

| Area | Note |
|---|---|
| Lead discovery in the app | CSV and Chrome extension only |
| After a reply | Reply → pipeline routing, onboarding, project tracking. Proposals step 1 is live (8 Dec). Payments: offers and creator codes become Paddle discounts at card checkout, Lemon Squeezy removed from the App (`claude/paddle-discounts`, 8 Dec) |
| Autopilot | Parked, not removed |
