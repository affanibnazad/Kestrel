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
