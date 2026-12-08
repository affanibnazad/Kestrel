# Hosted Kestrel MCP (step 1) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Claude Code / Codex connect to `https://kestrelleads.com/api/mcp` with one address, sign in through the browser (OAuth), and get the same 36 tools the local connector has. Trial users included.

**Architecture:** Supabase Auth's OAuth 2.1 server issues normal user JWTs (ES256, `sub` = user, extra claim `client_id`), so the existing Bearer path in `src/lib/supabase/server.ts` and row-level security work unchanged. Kestrel adds a consent page, protected-resource metadata, and a stateless Streamable HTTP MCP route that ports the 36 tools from `quarry-cloud/mcp/src/index.ts`, with the user's Bearer client in place of the local session.

**Tech Stack:** Next.js 16.4.6 (cacheComponents), `@supabase/supabase-js` 2.118.0 (`auth.oauth.*`), `@modelcontextprotocol/sdk` 1.32.2 (same as the connector), node test runner (`tests/*.test.mjs`), Playwright for the staging end-to-end check.

**Spec:** `docs/superpowers/specs/2026-12-08-own-ai-and-hosted-mcp-design.md` (sections 7, 9 step 1, 10).

## Global Constraints

- Staging only (`xjqtgvhnbyepfinqonzm`); never any command against live `psocpxaphnfgbxpnkonk`.
- Tests use real staging data, no mocks, no route intercepts.
- Never print a token, key or password. Tokens only in the `Authorization` header, never in a URL.
- Tool names and inputs match the local connector exactly (`/Users/affanibnazad/Documents/Database/quarry-cloud/mcp/src/index.ts`).
- Read the Next.js 16 guide in `node_modules/next/dist/docs/` for route handlers before writing them; `npx next typegen` before `tsc`.
- Design rules from `AGENTS.md`: SF Pro, pill buttons (`border-radius: 9999px`), flat, single-outline. The consent page reuses the login page's look; Affan OKs its look before merge.
- No migration in this step.
- Copy in short, simple English.

## Prerequisite (Affan's OK, not a task)

Turn on the OAuth server in the **staging** Supabase dashboard: Authentication → OAuth Server → enable; Authorization Path `/oauth/consent`; dynamic client registration ON. Site URL stays as it is (staging uses the dev server origin for testing; the builder notes which). Live is turned on only when step 1 ships, with Affan.

## Review Focus

1. A signed-out person opens the consent link → sent to `/login` and back to the same consent request, not a dead page.
2. A person in two teams → tools work only on their **current** team (the connector's `T()` pinning), never mixing teams.
3. Expired access token (after 1 hour) → `/api/mcp` answers 401 with `WWW-Authenticate` so the client refreshes, never a 500.
4. A Viewer role → read tools work, changing tools refuse with the same message as the connector.
5. Ended trial / ended plan → every tool answers the plain "choose a plan" message; `tools/list` still works so the client does not look broken.

---

### Task 1: Trial gets MCP

**Files:**
- Modify: `src/lib/plans.ts:73-76` (`mcpAllowed`)
- Modify: `src/app/app/mcp-view.tsx` (the "paid plans only" text)
- Test: `tests/mcp-allowed.test.mjs`

**Interfaces:**
- Produces: `mcpAllowed(a: { plan?: string|null; active?: boolean|null; access_until?: string|null } | null, now?: number): boolean`. Same signature, new rule: any team with `active !== false` (trial included). Ended trial/plan (`active === false`) → false.

- [ ] **Step 1: Write the failing test** `tests/mcp-allowed.test.mjs`: `mcpAllowed({ plan: "trial", active: true })` → true; `mcpAllowed({ plan: "trial", active: false })` → false; `mcpAllowed({ plan: "pro", active: true })` → true; `mcpAllowed(null)` → false.
- [ ] **Step 2: Run** `node --conditions=react-server --import tsx --test tests/mcp-allowed.test.mjs`. Expected: the first case FAILS.
- [ ] **Step 3: Change `mcpAllowed`** and the message in `mcpGate` (`src/lib/mcp-server.ts`) to "Your Kestrel plan has ended. Choose a plan in the Kestrel App (Plan and billing)." Update the mcp-view copy: "Kestrel MCP works on every plan, including the free trial."
- [ ] **Step 4: Run** the test. Expected: PASS.
- [ ] **Step 5: Commit** `feat(mcp): trial users can use Kestrel MCP`.

### Task 2: OAuth consent page

**Files:**
- Create: `src/app/oauth/consent/page.tsx` (+ a small client component beside it)
- Test: `scripts/verify-hosted-mcp.mjs` (created here, extended in Tasks 3–4)

**Interfaces:**
- Produces: page at `/oauth/consent?authorization_id=<id>`.
  - Signed out → redirect to `/login?next=<this url>`. The builder checks that `/login` honours `next`, and adds it if not.
  - Calls `supabase.auth.oauth.getAuthorizationDetails(id)`. A `redirect_url` result (already consented) → redirect there.
  - Otherwise shows: client name, "wants to use your Kestrel account", the team name (from `my_account`), and two pill buttons: **Allow** (`approveAuthorization`) and **Cancel** (`denyAuthorization`). Each redirects to the returned `redirect_url`.
  - Bad or expired id → "This sign-in link has ended. Start again from Claude Code or Codex."

- [ ] **Step 1: Write the failing check** in `scripts/verify-hosted-mcp.mjs`. It reads `.env.staging.local` and refuses anything but staging. It then:
  1. Registers a client at `https://xjqtgvhnbyepfinqonzm.supabase.co/auth/v1/oauth/clients/register` with redirect `http://127.0.0.1:53999/cb`.
  2. Builds the authorize URL with PKCE.
  3. With Playwright, signs in as `STAGING_TEST_EMAIL`, opens it, expects the consent page to show the team name, and clicks **Allow**.
  4. Expects a redirect to `/cb?code=…`.
  5. Exchanges the code at the token endpoint and expects an `access_token` whose payload `sub` is the test user and that has a `client_id`.
  6. Checks that **Cancel** on a second request gives `error=access_denied`.
  7. Checks that a signed-out visit lands on `/login`.
- [ ] **Step 2: Run** `node scripts/verify-hosted-mcp.mjs` against the dev server (`.claude/launch.json` "kestrel-bkash-dev", port 3125). Expected: FAIL (404 on `/oauth/consent`).
- [ ] **Step 3: Build the page.**
- [ ] **Step 4: Run** again. Expected: the consent checks pass.
- [ ] **Step 5: Commit** `feat(mcp): OAuth consent page for Claude Code and Codex`.

### Task 3: MCP route, discovery and the 401 answer

**Files:**
- Create: `src/app/.well-known/oauth-protected-resource/route.ts`
- Create: `src/app/api/mcp/route.ts` (POST, GET and DELETE handled by the SDK's stateless Streamable HTTP transport; `maxDuration = 60`)
- Create: `src/lib/mcp/tools.ts` (filled in Task 4; here only `account` and `overview`)
- Modify: `src/proxy.ts` (or the current middleware file), only if it would redirect `/api/mcp` or `/.well-known/*` to login
- Test: extend `scripts/verify-hosted-mcp.mjs`

**Interfaces:**
- Produces: `buildKestrelMcp(sb: SupabaseClient, account: Account): McpServer` in `src/lib/mcp/tools.ts`. `Account` is the connector's type.
- Protected resource metadata JSON:
  - `resource`: `${SITE.url}/api/mcp`
  - `authorization_servers`: `[`${SUPABASE_URL}/auth/v1`]` (the issuer stays on `*.supabase.co`)
  - `bearer_methods_supported`: `["header"]`
- No Bearer, or a bad one, gives 401 with this header:
  `WWW-Authenticate: Bearer resource_metadata="${SITE.url}/.well-known/oauth-protected-resource"`
- Each request:
  1. Run `supabaseServer()` (Bearer).
  2. Run `mcpGate`.
  3. Build a fresh server.
  4. Handle the request.
  5. Close.
- The JSON body cap is 1 MB.

- [ ] **Step 1: Extend the check:**
  - Without a token: POST `/api/mcp` `initialize` → 401, and the header contains `resource_metadata=`.
  - GET the metadata → `authorization_servers[0]` ends with `/auth/v1`.
  - With the Task 2 token: `initialize` → 200; `tools/list` includes `account`; `tools/call account` returns the test team's name.
  - A token with one changed character → 401.
- [ ] **Step 2: Run.** Expected: FAIL (404).
- [ ] **Step 3: Install** `@modelcontextprotocol/sdk@1.32.2`, then build the route, the metadata, and the two tools.
- [ ] **Step 4: Run.** Expected: PASS. Then `npx next typegen && npx tsc --noEmit && npm run lint` gives no errors.
- [ ] **Step 5: Commit** `feat(mcp): hosted MCP endpoint with OAuth sign-in`.

### Task 4: Port the 36 tools

**Files:**
- Modify: `src/lib/mcp/tools.ts`
- Test: extend `scripts/verify-hosted-mcp.mjs`

**Interfaces:**
- Consumes: `buildKestrelMcp` from Task 3. Port the connector's `T()` team pinning, `app()` (now an in-process `fetch` to `${SITE.url}` or the request origin, with the same Bearer token), `out` / `fail` / `NOTE`, `RISKY` annotations, and every tool's zod input and output, unchanged.
- Remove only the local-only parts: `login`, `CALLBACK`, `__VERSION__`, and stdio.

- [ ] **Step 1: Extend the check.** On the staging test team:
  - `tools/list` has exactly the 36 names in spec section 7.
  - Read tools return without error: `overview`, `find_leads` limit 1, `get_lead`, `lists`, `offers`, `sequences`, `campaigns`, `email_accounts`, `conversations`, `do_not_contact`.
  - One reversible write, put back in `finally`: `add_do_not_contact` with a test address, then `remove_do_not_contact`.
  - `get_ai_task` with `task: "score"` returns instructions for one lead.
- [ ] **Step 2: Run.** Expected: FAIL (tools missing).
- [ ] **Step 3: Port the tools.**
- [ ] **Step 4: Run.** Expected: PASS. A second team on staging must not appear in any read result. Use `test:multitenant`'s second user if one is set up; otherwise log "skip".
- [ ] **Step 5: Commit** `feat(mcp): all 36 Kestrel tools on the hosted MCP`.

### Task 5: Settings → Kestrel MCP shows the new way

**Files:**
- Modify: `src/app/app/mcp-view.tsx`
- Modify: `page-rules/05-kestrel-ai.md`, `docs/BLUEPRINT.md` (MCP box → `/api/mcp`), `docs/HANDOFF.md`, `docs/PROGRESS.md`

**Interfaces:**
- The page shows, first, the address `https://kestrelleads.com/api/mcp` with a Copy pill.
- Then one line for each client, each with a Copy pill:
  - Claude Code: `claude mcp add --transport http kestrel https://kestrelleads.com/api/mcp`
  - Codex (`~/.codex/config.toml`): `[mcp_servers.kestrel]` and `url = "https://kestrelleads.com/api/mcp"`
- The old download stays below, under "Older way: Kestrel Connect app".
- Only existing classes and tokens. No new colors or spacing.

- [ ] **Step 1:** Build it. Then take a Playwright screenshot of `/app?view=mcp` (the builder checks the view id), signed in on staging, in light and dark.
- [ ] **Step 2:** `npm run test:design-lock`. Expected: PASS.
- [ ] **Step 3:** Commit `feat(mcp): settings show the hosted Kestrel MCP`.

### Task 6: Real client check

- [ ] **Step 1:** Expose the dev server only if needed. Prefer a Vercel preview deploy of the branch, because a real client needs https. On it, with the staging OAuth server, run `claude mcp add --transport http kestrel-staging <preview>/api/mcp`. Sign in as the staging test user and call `account`.
  - Expected: the browser shows the consent page, and `account` returns the test team.
  - If a preview needs Affan's OK or settings, stop and ask.
- [ ] **Step 2:** Record the result in `docs/PROGRESS.md`. Open the PR (after Affan's OK to push).
