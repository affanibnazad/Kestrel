# Kestrel handoff (30 Nov 2026)

Read this first if you are a new Claude session with no history. Then read `AGENTS.md`.

## What Kestrel is

Kestrel is a web app by Norven Studio for finding business leads, researching them, and sending personal outreach emails. It runs at https://kestrelleads.com. It is built with Next.js and Supabase.

## Where things live

| What | Where |
|---|---|
| Code | GitHub `affanibnazad/Kestrel`, branch `main` |
| Mac folders | `/Users/affanibnazad/Documents/Antigravity/Kestrel` and `/Volumes/aryanrawat/Documents/Antigravity/Kestrel` |
| Live database | Supabase project `psocpxaphnfgbxpnkonk` |
| Staging database | Supabase project `xjqtgvhnbyepfinqonzm` |
| Deploys | Vercel, run by hand from the Mac mini (`scripts/deploy-vercel.sh`) |
| Database changes | `supabase/migrations/`, each with a `_rollback.sql` file |

## The rules

1. Follow `AGENTS.md`. It wins over anything else.
2. Never touch the live database without the owner's clear OK. Test on staging first.
3. Every database change is a migration file in the repo. No one-off SQL on live.
4. Antigravity is used to do jobs. Its work must be reviewed before it is merged or run.
5. No deploy, push to `main`, or live SQL without the owner's OK.

## Where things stand

| Area | State |
|---|---|
| Live app | Runs `main` at `38509b1` (PR 36). PRs 37, 38, 39, 41, 42 and 43 are merged but **not deployed**. 38 removes the gradient theme. |
| Live database | Has 079 to 082. |
| 084 (cron app URL) | Held on live. First add the Vault secret `kestrel:app-url` = `https://kestrelleads.com`. |
| 087 and 20261130a_assistant_threads | In `main`, **not on live**. PRs 42 and 43 need `20261130a`. |
| Staging | Has all `main` migrations. Its Groq keys are rejected, so AI does not work there. |
| Live AI | The Nest moved to Groq on 30 Nov. |

The live app and database rows come from the owner's own reports. GitHub cannot confirm them. Check with the owner before you act on them.

## Open work

| Item | Notes |
|---|---|
| PR 40, admin two-step sign-in | Open. Needs migration 088 (in the PR). |
| Branch `ag/ai-queue-ui` | Antigravity job. Adds migration 085. Not reviewed. No PR. |
| Branch `ag/owner-keys` | Antigravity job. Adds migration 083. Not reviewed. No PR. |
| Design-lock re-baseline | Light and dark only. Do it after staging AI works. `npm run test:design-lock`. |
| Chat model | Maybe move the Kestrel AI chat to a stronger model. Not decided. |

## Next steps, in order

1. **Owner:** download the project files folder from the old Claude project (screenshots, Antigravity prompts, build tracker). It does not move to the new account.
2. **Owner:** paste the new Groq key into staging, in Owner → AI slots and in Settings → AI.
3. On staging, test PRs 41 to 43 and the gradient removal (38).
4. With the owner's OK: run 087 and `20261130a_assistant_threads` on live. Then deploy `main` from the Mac mini.
5. With the owner's OK: add the `kestrel:app-url` Vault secret on live, then run 084.
6. Review PR 40, test 088 on staging, then merge and run it on live.
7. Review `ag/ai-queue-ui` (085) and `ag/owner-keys` (083). Open PRs for them.
8. Re-baseline design-lock screenshots (light and dark).
9. Decide on the chat model.
