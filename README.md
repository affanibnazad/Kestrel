# Kestrel — Client Intelligence & Outreach Platform

> **Founder & Content Strategist:** Affan Ibn Azad (Norven Studio)  
> **Technical Stack:** Next.js 16.4.6 (Turbopack) | React 19.3.0 | TypeScript 5 | Supabase PostgreSQL 16 | Tailwind CSS 4.3.3 | Playwright  
> **Status:** Active Development on Next.js App Router + Remote Supabase Staging (`xjqtgvhnbyepfinqonzm`)  
> **Verified Code Counts:** `130` Node Unit Tests (`npm run test:unit`) | `94` Forward + `9` Rollback + `1` Pre-Flight SQL Files | `40` API Route Handlers (`46` total `route.ts`) | `26` Page Routes (`101` statically generated paths in `next build`)  

---

## 1. Project Overview

Kestrel is a service-agnostic **Client Intelligence & Outreach Platform** developed by **Norven Studio**. It is engineered to discover target businesses, analyze website signals with evidence, verify deliverability, craft hyper-personalized outreach sequences, and manage multi-channel campaign pipelines.

### Core Architectural Principles
1. **Evidence Over Hallucinated Insight**: Recommendations and outreach drafts must cite direct observations (website copy, technology tags, hiring signals) with verified source URLs and timestamps.
2. **Capability Truthfulness**: AI generates copy strictly from configured service proof points without inventing team members, case studies, or unverified claims.
3. **Strict Multi-Tenant Isolation**: Multi-tenant database boundary enforced via PostgreSQL Row Level Security (RLS) across all `69` tables defined in forward migrations (`65` application tables + `4` internal backup/metadata tables).
4. **Defensive UI & Error Containment**: Modular view-level error boundaries (`ViewErrorBoundary`) isolate view crashes without degrading sidebar navigation or global application shell state.
5. **Flat Minimalist Design System**: Strictly adheres to Norven Studio's verified design language (Apple SF Pro typography, capsule toggles, 100% rounded pill buttons, zero floating shadows, three themes — `light`, `dark`, and `auto` — and single outer outlines).

---

## 2. Technical Architecture

```
                  ┌──────────────────────────────────────────────┐
                  │                Client Layer                  │
                  │  Next.js 16.4 App Router / React 19 / CSS v4 │
                  │  - App Shell (src/app/app/shell.tsx)         │
                  │  - 60 App UI TSX Files + 26 page.tsx Routes  │
                  │  - ViewErrorBoundary & Generation Guards     │
                  └──────────────────────┬───────────────────────┘
                                         │ HTTP / Server Actions / Proxy
                                         ▼
                  ┌──────────────────────────────────────────────┐
                  │             Server & API Layer               │
                  │  40 API Route Handlers (46 total route.ts)   │
                  │  - Auth Guard & SSRF Protection (proxy.ts)   │
                  │  - Mail Sending Engine (Nodemailer/ImapFlow) │
                  │  - AI Router (Groq / Anthropic / Custom)     │
                  │  - Rate Limiting & HMAC Signature Validation │
                  └──────────────────────┬───────────────────────┘
                                         │ PostgreSQL Session (RLS)
                                         ▼
                  ┌──────────────────────────────────────────────┐
                  │           Database Layer (Supabase)          │
                  │  69 Tables (65 App + 4 Internal, 100% RLS)   │
                  │  - 46 Tables with Explicit RLS Policies      │
                  │  - 23 Tables Default-Deny (Zero Policies)    │
                  │  - 247 SECURITY DEFINER Functions (latest)   │
                  │  - 94 Forward Migrations (+9 Rollbacks +1)   │
                  └──────────────────────────────────────────────┘
```

### Key Directories
- `src/app/`: Next.js App Router entry points, `26` `page.tsx` routes, and `40` API route handlers under `src/app/api/` (`46` total `route.ts` handlers including auth, extension, connect, and download routes).
- `src/app/app/`: `60` TSX files covering the main shell and modular views (`shell.tsx`, `campaigns-view.tsx`, `inbox-view.tsx`, `pipeline-view.tsx`, `about-view.tsx`, `lead-brain/`, etc.).
- `src/lib/`: Core business logic modules (`ai-router/`, `ai-jobs.ts`, `lead-steps.ts`, `campaign.ts`, `inbox.ts`, `leads.ts`, `site-read.ts`, `scoring.ts`, `lemon.ts`, `assistant.ts`).
- `supabase/migrations/`: `104` SQL files total — `94` forward migrations (`85` numbered between `001_accounts.sql` and `088_admin_mfa.sql` plus `9` dated `2026*.sql` files), `9` rollback scripts (`8` `*_rollback.sql` plus `rollback_workstream1.sql`), and `1` read-only pre-flight check script (`079_lead_brain_BEFORE.sql`).
- `tests/` & `scripts/`: `6` Node unit test suites (`130` tests via `npm run test:unit`) and `11` end-to-end verification scripts (`scripts/verify-*.mjs`).
- `docs/`: Canonical system documentation (`DESIGN.md`, `PROGRESS.md`, `BLUEPRINT.md`, `ADMIN_PORTAL_PLAN.md`, `HANDOFF.md`).
- `page-rules/`: Design and layout rules for individual screens.

---

## 3. Installation & Local Setup

### Prerequisites
- **Node.js**: `v20.x` or later
- **npm**: `v10.x` or later
- **PostgreSQL**: `v15.x` or `v16.x` (or Supabase local/remote instance)
- **Chromium**: Required for Playwright automated UI verification

### Step-by-Step Setup

1. **Clone the repository:**
   ```bash
   git clone git@github.com:affanibnazad/Kestrel.git
   cd Kestrel
   ```

2. **Install project dependencies:**
   ```bash
   npm install
   ```

3. **Install Playwright Chromium browser:**
   ```bash
   npx playwright install chromium
   ```

4. **Configure environment variables:**
   ```bash
   cp .env.example .env.local
   # Edit .env.local with your Supabase credentials and internal server secrets
   ```

5. **Start the local Next.js development server:**
   ```bash
   npm run dev
   ```
   The application will start on `http://localhost:3333`.

---

## 4. Environment Variables Reference

All configurable environment variables are documented in `.env.example`. Real credentials must **never** be committed to Git.

| Variable | Scope | Required | Description |
|---|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Client & Server | **Yes** | HTTPS URL of your Supabase project (e.g. `https://xyz.supabase.co`). |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Client & Server | **Yes** | Supabase publishable key (starts with `sb_publishable_`) or legacy anon key. |
| `MAIL_SERVER_SECRET` | Server-Only | **Yes** | 32+ character random secret used to authenticate internal Next.js calls to Supabase RPCs. |
| `RESEND_API_KEY` | Server-Only | Optional | Resend API key for delivering contact form messages via `/api/contact`. |
| `CONTACT_INBOX` | Server-Only | Optional | Email address where contact form submissions are delivered. |
| `ANTHROPIC_API_KEY` | Server-Only | Optional | Fallback Anthropic Claude key for AI features. Teams can configure their own keys in UI. |
| `VERIFIER_URL` | Server-Only | Optional | External SMTP email verification endpoint. |
| `VERIFIER_SECRET` | Server-Only | Optional | Shared token for external email verifier server. |
| `NEXT_PUBLIC_SENTRY_DSN` | Client & Server | Optional | Sentry monitoring DSN for runtime telemetry. |

---

## 5. Database Schema & Migration Instructions

Kestrel's database schema lives in `supabase/migrations/` (`104` SQL files total).

### Migration Chain Details
- **Forward Migrations:** `94` files (`85` numbered between `001_accounts.sql` and `088_admin_mfa.sql`, plus `9` dated `2026*.sql` files). Number `080` is shared by two files (`080_ai_jobs_rate_limit_retries.sql`, `080_ai_worker_rpc.sql`); `083` and `085` live on other branches; migrations `076` and `086` do not exist (reason unknown).
- **Rollback Scripts:** `9` files (`8` `*_rollback.sql` files + `rollback_workstream1.sql`).
- **Pre-Flight Check Script:** `1` read-only file (`079_lead_brain_BEFORE.sql`).
- **Tenant Helper Grant:** `20261123e_grant_my_team_id.sql` explicitly grants `EXECUTE` on `public.my_team_id(boolean)` to role `authenticated`.

### Applying Migrations via Supabase CLI
```bash
# If using local Supabase CLI:
supabase db reset
# Or push to remote project:
supabase db push
```

### Table & Row Level Security (RLS) Breakdown
- **100% RLS Enabled:** All `69` tables defined across forward migrations (`65` application tables + `4` internal backup/metadata tables) have `ENABLE ROW LEVEL SECURITY`.
- **46 Tables with Explicit Policies:** Enforce tenant/owner isolation via helper functions (`is_member(team_id)`, `can_edit(team_id)`, `can_block(team_id)`, `user_id = auth.uid()`, `team_id = my_team_id(true)`).
- **23 Tables Default-Deny (Zero Direct Policies):** `19` application tables (`access_codes`, `access_grants`, `admin_actions`, `admin_security`, `admins`, `assistant_kestrel_keys`, `assistant_model_names`, `assistant_settings`, `commissions`, `contact_messages`, `creator_applications`, `creators`, `google_mail_settings`, `integration_outbox`, `lemon_settings`, `offers`, `referrals`, `team_keys`, `verifier_settings`) plus `4` internal backup/metadata tables (`_campaign_deletions_invalid_users_backup`, `_campaign_deletions_orphans_backup`, `_workstream1_baseline_metadata`, `_workstream1_vault_triggers_baseline_metadata`). Access is mediated exclusively by `SECURITY DEFINER` RPCs or server privileges.

### SECURITY DEFINER Function Inventory
Across all forward migrations, `321` non-comment `SECURITY DEFINER` declarations resolve to **`247` latest active `SECURITY DEFINER` function definitions** (`245` distinct function names, out of `264` total parsed functions). Run `node` / Python against `supabase/migrations/*.sql` or see the security audit before production release.

---

## 6. API Route Handlers

Kestrel includes **`40` API route handlers** under `src/app/api/**/route.ts` (plus `6` app/auth/extension/connect `route.ts` handlers = **`46` total `route.ts` files**). Key endpoints include:

| Route | Methods | Authentication | Description |
|---|---|---|---|
| `/api/contact` | POST | Public (CSRF/Rate-limited) | Submits contact inquiries to `CONTACT_INBOX`. |
| `/api/ai` | POST | Authenticated Session | AI fit-scoring and structured recommendation generation. |
| `/api/assistant` | POST | Authenticated Session | Natural language tool-calling assistant engine. |
| `/api/autopilot/tick` | POST | Server Secret | Automated find → score → write loop runner. |
| `/api/mail/tick` | POST | Server Secret | High-throughput email dispatch runner with rate-limiting. |
| `/api/mail/suggest` | POST | Authenticated Session | Contextual reply suggestion generator. |
| `/api/mail/placement` | POST / GET | Authenticated Session | SPF/DKIM/DMARC deliverability diagnostic tool. |
| `/api/mail/blacklist` | POST | Authenticated Session | Domain and IP reputation monitor. |
| `/api/verify` | POST | Authenticated Session | Email syntax, MX record, and SMTP mailbox verification. |
| `/api/spam/fix` | POST | Authenticated Session | Spam-word detector and email deliverability optimizer. |
| `/api/billing/checkout`| POST | Authenticated (Owner Only)| Lemon Squeezy checkout session generator. |
| `/api/billing/webhook` | POST | Lemon Squeezy HMAC | Webhook listener for subscription activations/cancellations. |
| `/api/owner/offers` | GET / POST | Authenticated (Admin) | Platform offer creation and tier management. |
| `/connect/update` | GET | Signed Token | Version check and auto-updater for Kestrel Connect desktop bridge. |
| `/app/download/[file]` | GET | Authenticated Session | Protected asset downloader with path traversal protection. |

---

## 7. Testing & Quality Verification Suite

Kestrel includes **`6` Node unit test suites (`130` tests across `19` sub-suites in `tests/*.test.mjs`)** plus **`11` Playwright/staging verification scripts (`scripts/verify-*.mjs`)**.

### Automated Test Scripts

Run the suites via npm:

```bash
# 1. All pure-function Node unit tests (130 tests across 6 files)
npm run test:unit

# 2. AI router, worker retries, QC, and greeting rules (98 tests in tests/ai-router.test.mjs)
npm run test:ai

# 3. Staging end-to-end verification suites (6 scripts: auth, multitenant, errors, all, navigation, readiness)
npm run test:full

# 4. Visual baseline diff & staging preflight
npm run test:design-lock
npm run preflight:staging
```

### Static Analysis & Build Verification
```bash
# TypeScript compiler check (0 errors)
npx next typegen && npx tsc --noEmit

# ESLint code style check
npm run lint

# Production Next.js Turbopack compilation (101 statically generated paths)
npm run build
```

---

## 8. Current Development Phase & Staging Status

> [!IMPORTANT]
> **Verification Scope Notice:**  
> Staging end-to-end scripts execute against the dedicated remote Supabase staging project (`xjqtgvhnbyepfinqonzm`), while unit tests (`npm run test:unit`, `130` tests) validate pure application and routing logic without mocks on staging UI.

The following items remain tracked in the security verification backlog:

| # | Limitation | Classification | Description & Planned Resolution |
|---|---|---|---|
| **L-01** | **Cross-Tenant HTTP Request Suite** | `PARTIAL` | Concurrent HTTP tests across multiple authenticated team sessions on all newer `/api/*` routes remain to be expanded. |
| **L-02** | **Remote Staging Project** | `ACTIVE` | Dedicated remote Supabase staging project `xjqtgvhnbyepfinqonzm` is configured via `.env.staging.local`. |
| **L-03** | **Real Supabase Auth Sessions** | `ACTIVE (STAGING)` | Playwright staging scripts sign in with real Supabase staging test users (`test:auth`, `preflight:staging`). |
| **L-04** | **Full Table RLS Matrix** | `SCOPED` | `69` tables (`65` app + `4` internal backup/metadata) have `ENABLE ROW LEVEL SECURITY`; per-table cross-tenant checks should be kept current as new tables are added. |
| **L-05** | **SECURITY DEFINER Audit** | `IN PROGRESS` | `247` latest active `SECURITY DEFINER` function definitions exist across forward migrations and require ongoing procedural review of `search_path`, auth/team checks, and grants. |

---

## 9. Design System Rules (Norven Studio Standard)

Every UI modification must comply with the Norven Studio design rules:
- **Typography:** Strictly Apple SF Pro (`-apple-system, BlinkMacSystemFont, "SF Pro Text", "SF Pro Display"`). No other fonts.
- **Capsule Toggles:** All navigation bars (`.seg`, `.kcamp-tabs`, `.ktabs`, `.int-tabs`, `.kinbox-tabs`) must be smooth rounded capsule containers with active sliding pills. No bottom underlines or horizontal divider lines.
- **100% Rounded Buttons:** Every button site-wide has `border-radius: 9999px !important;`.
- **Flat Minimalist:** Zero floating drop shadows (`box-shadow: none`), zero `translateY` hover lifts. Clean 1px solid flat borders.
- **Three Themes:** Seamless switching across `light` (stone), `dark` (deep slate `#0B0E14`), and `auto` (OS preference).
- **Single Outer Outline:** All input bars, search inputs, and dropdowns have exactly one outer line with zero nested inner borders.
- **Semantic Palette:** `#3B82F6` (accent), `#0EA5A4` (research), `#8B5CF6` (fit), `#D97706` (warning), `#16A34A` (success), `#DC2626` (failure), `#8A8A8A` (neutral).

---

## 10. License

Copyright © 2026 **Norven Studio**. All rights reserved.  
Private proprietary software. Unauthorized reproduction, distribution, or reverse engineering is strictly prohibited.
