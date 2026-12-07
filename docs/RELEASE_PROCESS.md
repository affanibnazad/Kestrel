# Kestrel release process (Affan, 4 Dec)

Claude does the work and all checks. Affan only gives the OK to push and deploy.

| Step | Who | What |
|---|---|---|
| 1. Build | Claude | On a new branch, never on main. |
| 2. Staging test | Claude | Real staging data only: dark, light, phone (390 px), click tests, other pages unchanged. |
| 3. Automatic checks | GitHub | `.github/workflows/checks.yml` on every PR and push to main: route types, type check, lint, UI design rules, unit tests. A PR with a failing check is not merged. |
| 4. OK | Affan | One OK to push and deploy. |
| 5. Deploy | Claude | Safe CLI deploy from a clean clone of main (see memory: deploy method). |
| 6. Live check | Claude | `npm run check:live -- --css <new classes>` plus the Vercel runtime-error list. Claude reports the result; Affan is not asked to check. |

Limit: live signed-in pages are not checked (test users are staging-only, AGENTS.md). Staging covers signed-in pages.

## Added 7 Dec 2026

| Area | Rule | Enforced by |
|---|---|---|
| **Migrations** | A PR that adds a migration is not merged until it has run on staging and live. `node scripts/run-sql.mjs [--staging] supabase/migrations/<file>.sql` records each run (date + SHA-256) in `supabase/applied-migrations.json`; commit that file in the same PR. Order: staging → live → merge → deploy. Migrations must stay additive, because live gets them before the code. | `checks.yml` → `scripts/check-migrations.mjs` |
| | A migration that ran is never edited (hash check). New files are named `YYYYMMDDx_name.sql`; numbered names ended at 089. | same |
| | Known history: `076` and `086` do not exist; two files share `080`. Left as is. Entries marked `baseline` were not checked on live: confirm once with the probe in `docs/STAGING_MIGRATIONS.md`. | warning only |
| **Staging e2e** | Sign in → real campaign email → reply from a CI mailbox → reply visible in Replies, on every PR and push to main. Skips (passes with a warning) until its secrets are set. | `.github/workflows/e2e-staging.yml` → `scripts/e2e-staging-reply.mjs` |
| **Extension** | Release a new zip with `node scripts/release-extension.mjs [--staging] <zip> --source owner/repo@commit`: checks the zip's manifest version, uploads `Kestrel-extension-<version>.zip` to the private `downloads` bucket (never overwrites on live), writes `src/lib/extension-release.json`. Commit it in a PR, then deploy. The download route refuses a stored zip whose SHA-256 does not match. | `checks.yml` → `scripts/check-release.mjs` |
