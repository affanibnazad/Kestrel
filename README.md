# Kestrel

Lead research and outreach web app by Norven Studio (Affan Ibn Azad). Live at https://kestrelleads.com.

**New here? Read `docs/HANDOFF.md` first**, then `AGENTS.md` (the rules) and `docs/RELEASE_PROCESS.md`.

This README holds no counts (tests, migrations, routes, tables). Counts went stale every week. Run the commands below for real numbers.

---

## 1. What it does

Research a business lead with evidence from its website → match it to one of your services → write a personal email for that service → send it as a sequence → read replies.

Not built: lead discovery inside the app, and anything after a reply (proposals, onboarding, project tracking). Autopilot is parked. See `docs/KESTREL_GAP_ANALYSIS.md`.

Stack: Next.js (App Router) + React + TypeScript, Supabase (Postgres with RLS), Vercel. Versions: `package.json`.

## 2. Code layout

| Path | What |
|---|---|
| `src/app/app/` | The signed-in app: `shell.tsx` and one `*-view.tsx` per screen |
| `src/app/api/` | API routes |
| `src/lib/` | Business logic: `ai.ts`, `ai-router/`, `ai-jobs.ts`, `lead-steps.ts`, `campaign.ts`, `sequence.ts`, `inbox.ts`, `site-read.ts`, `scoring.ts` |
| `supabase/migrations/` | Database migrations. `supabase/applied-migrations.json` records where each one ran. |
| `tests/` | Unit tests (`node --test`) |
| `scripts/` | Staging checks, `run-sql.mjs`, `check-live.mjs`, release and deploy helpers |
| `page-rules/` | Rules per screen. Read before changing a page. |
| `docs/` | `HANDOFF.md`, `PROGRESS.md`, `RELEASE_PROCESS.md`, `DESIGN.md`, `BLUEPRINT.md`; old docs in `docs/archive/` |
| `parked/` | Parked features kept in git |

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

## 5. Database migrations

Do **not** use `supabase db push`. Migrations are run one file at a time with `scripts/run-sql.mjs`, staging first, then live, **before** the PR is merged:

```bash
node scripts/run-sql.mjs --staging supabase/migrations/<file>.sql
node scripts/run-sql.mjs supabase/migrations/<file>.sql   # live: Affan only
```

`run-sql.mjs` records each run in `supabase/applied-migrations.json`. Commit that file in the same PR. CI (`scripts/check-migrations.mjs`) fails a PR whose migration has no live entry or was edited after it ran. New files are named `YYYYMMDDx_name.sql`. Full flow: `docs/HANDOFF.md`.

---

## 6. Main API routes

| Route | Methods | Authentication | Description |
|---|---|---|---|
| `/api/contact` | POST | Public (CSRF/Rate-limited) | Submits contact inquiries to `CONTACT_INBOX`. |
| `/api/ai` | POST | Authenticated Session | AI fit-scoring and structured recommendation generation. |
| `/api/assistant` | POST | Authenticated Session | Natural language tool-calling assistant engine. |
| `/api/autopilot/tick` | POST | — | Parked: returns 404. |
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

## 7. Tests and checks

```bash
npm run test:unit            # all unit tests (tests/*.test.mjs)
npm run test:ai              # AI router tests only
npx next typegen && npx tsc --noEmit
npm run lint
npm run check:ui             # UI design rules
node scripts/check-migrations.mjs

# Staging only (needs .env.staging.local)
npm run test:full
npm run test:design-lock
npm run preflight:staging

# After a deploy
npm run check:live
```

CI runs the first group on every PR (`.github/workflows/checks.yml`). `.github/workflows/e2e-staging.yml` runs a real sign-in → send → reply test on staging once its secrets are set; until then it skips.

---

## 8. Design rules

`AGENTS.md` section 3 and `docs/DESIGN.md`. Not repeated here, so there is one copy to keep current.

---

## 9. License

Copyright © 2026 **Norven Studio**. All rights reserved.
Private proprietary software. Unauthorized reproduction, distribution, or reverse engineering is strictly prohibited.
