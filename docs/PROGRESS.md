# Kestrel — Project Progress & Verified Test Baseline

> **Status:** Authoritative Progress Tracker & Verified Baseline  
> **Last Updated:** 30 November 2026 (Docs Truth Sync)  
> **Environment:** Staging Verified (`.env.staging.local` → Supabase `xjqtgvhnbyepfinqonzm`)  
> **Database:** `94` Forward Migrations (`85` numbered + `9` dated), `9` Rollback Scripts, `1` Pre-Flight SQL File (`104` total SQL files)  

---

## 1. Current Verified Test Suites

All end-to-end tests run against real staging data with zero mocks or route intercepts; pure-function unit tests run offline via `node --test`.

| Test Suite | Command | What It Verifies | Verified Scope | Status |
|---|---|---|---|---|
| **All Unit Tests** | `npm run test:unit` | `tests/*.test.mjs` (`6` files: AI router, admin audit, admin MFA, mail scan, preflight probes, team export). | **130 / 130 Passed** (`19` suites) | **PASS** |
| **AI Router & Jobs** | `npm run test:ai` | `tests/ai-router.test.mjs` — slot resolution, fallback rules, worker retries, QC word counts, greeting rules. | **98 / 98 Passed** (`13` suites) | **PASS** |
| **Staging & Playwright Verification** | `npm run test:full`, `npm run test:design-lock`, `node scripts/verify-qc-review.mjs` | `11` verification scripts under `scripts/verify-*.mjs` covering auth/demo, multi-tenant RLS, error boundaries, UI layout, navigation, readiness, and visual design lock. | **11 scripts** | **Staging suite** |
| **TypeScript Typecheck** | `npx next typegen && npx tsc --noEmit` | Strict TypeScript types across all source files. | **0 Errors** | **PASS** |
| **Production Build** | `npm run build` | Next.js Turbopack optimized production build (`101 / 101` statically generated paths; `40` API + `6` app/auth `route.ts` handlers; `26` `page.tsx` routes). | **Compiled cleanly** | **PASS** |

---

## 2. Infrastructure & Database Status

| Component | Status | Details |
|---|---|---|
| **Migrations** | **94 Forward / 9 Rollback** | `104` SQL files in `supabase/migrations/` (`85` numbered `001_accounts.sql`..`088_admin_mfa.sql` + `9` dated `2026*.sql`, `9` rollback scripts, `1` pre-flight check `079_lead_brain_BEFORE.sql`). `080` is used twice; `083` and `085` live on other branches; migrations `076` and `086` do not exist (reason unknown). |
| **Remote Staging Project** | **Active** | Remote Supabase staging instance `xjqtgvhnbyepfinqonzm` with verified test users and admin role. |
| **Multi-Tenant RLS** | **100% Enforced** | `69` tables defined across forward migrations (`65` application tables + `4` internal backup/metadata tables), all `69` with `ENABLE ROW LEVEL SECURITY` (`46` with explicit policies, `23` default-deny). |
| **Admin Role Isolation** | **Verified (A1)** | Platform admin (`staging-admin@kestrelleads.com`) accesses Owner portal; regular users are redirected to Home. |

---

## 3. Parked Features (r9 Complete)

In accordance with r9, parked features have been moved out of the active user interface:
- **Standalone AI Chat**: Moved from `src/app/kestrel-ai-chat/` to `parked/kestrel-ai-chat/` (kept in git). Route redirects to `/`.
- **Direct Send**: "Write Email" button and unprompted direct composition pane hidden from Replies (`inbox-view.tsx`).
- **Desktop Connect App**: `.dmg`/`.exe` download card hidden in Integrations (`mcp-view.tsx`). Direct terminal MCP instructions kept.
- **Autopilot (Automations)**: Sidebar nav hidden; `/app?view=autopilot` redirects to Home; `/api/autopilot/tick` returns 404.
- **Database Tables**: All related database tables stay intact. Zero tables dropped.

---

## 4. Documentation Reorganization (r8 Complete)

- Single source of truth per topic: `docs/DESIGN.md`, `docs/PROGRESS.md`, `docs/BLUEPRINT.md`.
- Legacy and duplicate audit files preserved in `docs/archive/`.
- Universal developer rules and boundaries maintained in `AGENTS.md`.

---

## 5. UI Polish List

Pending visual polish items approved for future iteration:
- **Service Catalog Group Spacing**: 16px gap between field groups in Service Catalog (`about-view.tsx`).
- **Service Catalog Section Titles**: Bigger, more distinct section title typography.
- **Proof Row Inputs**: Wider proof row inputs (text is currently cut off in client/result inputs).

