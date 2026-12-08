# Own AI only + Kestrel MCP on kestrelleads.com: design

Date: 8 Dec 2026. Status: waiting for Affan's OK.

## 1. Intent (Affan's words, 8 Dec 2026)

Kestrel stops paying for AI. Every team brings its own AI, by one of two routes:

| Route | What the user does | Who pays |
|---|---|---|
| **1. Own API key** | Adds a Claude, ChatGPT, Gemini, OpenRouter, Groq or NVIDIA key in Settings → Connections | The user, to that AI company |
| **2. Own Claude Code / Codex plan through MCP** | Connects Claude Code or Codex to Kestrel MCP. Their own AI plan does the thinking. | The user's existing AI plan |

Everything a user can do in the Kestrel app must also be possible from MCP.

Affan's decisions:
- Teams already paying keep Kestrel's included AI **until their plan renews** (8 Dec 2026).
- **Free-trial users get MCP** (8 Dec 2026). Today MCP is paid plans only.
- How it is built (hosted MCP on kestrelleads.com) was Claude's pick, shown to Affan before this doc.

## 2. Why

- Kestrel's AI bill grows with every user. With own AI it does not.
- Users who already pay for Claude Code or Codex do not want to pay for AI twice.
- MCP turns Kestrel into a tool the user's own AI can drive end to end.

## 3. Goals, non-goals, anti-goals

**Goals**
1. No Kestrel-paid AI for any team without a grandfathered period (section 6).
2. Every AI job in the app works with route 1. Every AI job also has an MCP route (route 2).
3. Every app action has an MCP tool (section 7).
4. MCP is hosted on kestrelleads.com. New tools go live with a normal deploy. No installer, no signed build.
5. Trial users can use MCP.
6. Clear messages when a team has no AI: say the two routes and where to set them up.

**Non-goals (this project)**
- Plan prices. Affan changes prices in Paddle himself if he wants. AI never touches Paddle.
- Replies "Won" deal value, analytics revenue, buying signals. These come next, and are built MCP-first under this rule.
- Turning Autopilot back on (still parked).
- Removing the old local connector (`quarry-cloud/mcp`, Kestrel Connect). It keeps working; we stop adding to it.

**Anti-goals (a failure even if it works)**
- A team silently uses Kestrel-paid AI after its grandfathered date.
- A paying team loses AI before its renewal date.
- An MCP user can see or change another team's data.
- A long-lived MCP token is stored in plain text, printed, or put in a URL.
- MCP AI results skip the checks the app's own AI results go through.
- Any change to layout, colors, fonts or spacing beyond the copy and the new MCP settings block that Affan approves.

## 4. Constraints

- Live database: SQL is run by Affan in the Supabase editor; Claude never runs commands against live.
- Tests use real staging data, no mocks.
- Keys stay in Supabase Vault. Never printed.
- Next.js 16 rules (`node_modules/next/dist/docs/`), migrations guard, probe file, `applied-migrations.json`.
- Design rules in `AGENTS.md` (SF Pro, capsule tabs, pill buttons, flat, single outline).

## 5. Approaches considered

| | Approach | Trade-off | Picked |
|---|---|---|---|
| A | Keep the local connector (`quarry-cloud/mcp/src/index.ts`, 36 tools) and add tools there | Each change needs a signed build and Affan's publish. Source has no GitHub remote (lost if that Mac is lost). | No |
| **B** | **Hosted MCP inside the Kestrel app (`/api/mcp`, Streamable HTTP)** | More setup once (auth for a remote MCP). After that, tools ship with every deploy and are tested in the main repo. | **Yes (Claude's pick)** |
| C | Both: hosted, with the local connector as a thin proxy | Two things to keep in step for no real gain | No |

## 6. Kestrel-paid AI: switching it off

**Today** (`src/lib/ai-router/run.ts`):
- `KESTREL_ALWAYS_TASKS` (chat, reply_suggest, reply_label, spam_fix) always use Kestrel's AI.
- `TEAM_KEY_TASKS` (research, explain, voice, score, write, qc) use the team key, and fall back to Kestrel's AI when there is none.
- `proposal` follows the team-key path.
- Plans promise "Kestrel AI included: N AI actions a month" (`src/lib/plans.ts`).

**After**
- New column `teams.included_ai_until timestamptz`. The migration sets it, once, to the team's current paid period end for every team on an active paid plan (Paddle or bKash) at the time it runs. Everyone else: null.
  - Paddle: the current period end (`paid_until`).
  - bKash prepaid: `paid_until` (the plan ends, it does not renew).
  - Renewing does **not** move the date. Free trial: null.
- One server-side check: Kestrel's AI may be used only when `now() < included_ai_until`. It goes inside the same database gate the key lookup uses today (`ai_key_for_server` / `assistant_included` / `ai_slot_for_server`), so it cannot be skipped from the app.
- All tasks, including the four "always Kestrel" ones, use the team's own key first. Kestrel's AI is used only by grandfathered teams with no key.
- No key and not grandfathered:
  - Buttons a person clicks show: "Kestrel AI needs your own AI. Add a key in Settings → Connections, or connect Claude Code / Codex with Kestrel MCP." (link to both).
  - Background jobs never fail loudly:
    - Reply labels: code-only labels (`src/lib/inbox.ts` rules).
    - QC: the existing `code_checks_only` fallback.
    - Anything else in the background: skipped and left for MCP or the next run with a key.
- Monthly AI allowance counting stays for grandfathered teams only. With a team key or MCP there is no Kestrel limit.
- Copy changes: plan cards and the price page say "Bring your own AI: your API key, or Claude Code / Codex through Kestrel MCP" instead of "Kestrel AI included". Kestrel AI → Personalize no longer offers "Kestrel's own AI" to non-grandfathered teams.
- Owner → AI slots stay (grandfathered teams still use them). Retiring them is later, after the last grandfathered date passes.

## 7. Hosted Kestrel MCP

**Address:** `https://kestrelleads.com/api/mcp` (Streamable HTTP, `@modelcontextprotocol/sdk`).

**Sign-in (my call, with a fallback):**
- First choice: OAuth, so Claude Code / Codex / Claude Desktop open a browser and the user approves Kestrel. The builder first checks (spike) whether Supabase Auth's OAuth server works on our projects. If it does, the MCP gets a normal Supabase user session, and row-level security works as in the app.
- Fallback: a personal Kestrel MCP token.
  - Created in Settings → Kestrel MCP and shown once.
  - Stored only as a SHA-256 hash. Revocable. Tied to one user and one team.
  - Sent as `Authorization: Bearer`. Never in a URL.
  - The route then calls only `security definer` functions that take the token's user and team and apply the same role rules as RLS.
- Either way: one user, one team, the user's role (viewer, researcher, manager, owner) limits what tools do. Rate limit per token.

**Who can use it:** trial and paid plans (change `mcpAllowed` in `src/lib/plans.ts` to include an active trial). An ended plan gets the same plain message as today.

**Tools.** Same names as the local connector where they exist, so existing prompts keep working.

| Group | Tools |
|---|---|
| Existing 36 | account, overview, find_leads, get_lead, lists, offers, sequences, campaigns, campaign, email_accounts, conversations, do_not_contact, autopilot, get_ai_task, save_ai_results, send_test, find_emails, set_fit, keep_or_remove, add_to_list, add_do_not_contact, remove_do_not_contact, save_offer, save_sequence, create_campaign, update_campaign, set_campaign_accounts, restore_campaign, start_campaign, add_leads_to_campaign, pause_campaign, stop_campaign, set_reply_stage, mark_reply_done, reply, save_autopilot |
| New: leads | add_leads (same checks and limits as CSV import), set_lead_result (meeting / won with value + currency / lost with reason) |
| New: proposals | proposals (list), save_proposal, send_proposal (returns the link), withdraw_proposal |
| New: services | services list and save, if the service catalog is separate from offers (builder checks `20261123f_service_catalog.sql`) |
| New: analytics | analytics (the same numbers the Analytics page shows) |
| AI jobs | `get_ai_task` / `save_ai_results` grow from 2 kinds (score, emails) to all user-facing AI jobs: research, score, emails, reply_suggest, reply_label, proposal, spam_fix, voice. Each kind: Kestrel returns the same instructions the app's AI gets; the user's AI does the work (it may read the lead's website itself); Kestrel saves the result through the **same checks** as the app's AI (for example research observations need a source; proposals never get a price from AI). |

`chat` gets no MCP kind: Claude Code / Codex is the chat. `explain` and `qc` run inside other jobs.

**Old local connector:** keeps working against the same app routes. Settings → Kestrel MCP shows the hosted address first, with one-line setup for Claude Code and Codex, and the old download below it as "older way".

## 8. Blueprint and docs

- `docs/BLUEPRINT.md`: AI section says "own AI only: team key or MCP; Kestrel AI slots only for grandfathered teams until their date". MCP box points to `/api/mcp`.
- `docs/KESTREL_GAP_ANALYSIS.md`: K is linked to replies already (reply stage moves the lead); L is built. Fix those rows.
- `docs/HANDOFF.md`, `docs/PROGRESS.md`, `page-rules/05-kestrel-ai.md`: the two routes.

## 9. Order of work (each step its own PR, Affan OKs each ship)

1. Hosted MCP with the existing 36 tools + sign-in + trial access. Safe: adds only.
2. New MCP tools (leads, proposals, services, analytics) and all AI job kinds.
3. Own-key-first for every task, code-only fallbacks for background jobs.
4. Switch off Kestrel-paid AI: `included_ai_until` migration (Affan runs it on live), the gate, copy changes, blueprint.

## 10. Calls Claude made (Affan can change any of them)

| # | Question | Call |
|---|---|---|
| 1 | Sign-in if OAuth does not work | Do **not** write a security-definer function for every tool. The builder stops after the spike and reports the size to Affan before choosing a fallback. Short-lived JWTs are only possible if the project still has a JWT signing secret. |
| 2 | What "everything from MCP" covers | Leads, lists, research, scoring, writing, services/offers, sequences, campaigns, replies, pipeline results, proposals, analytics, Do-not-contact, CSV-style import, export. **Not from MCP, for safety:** billing and plans, team members and roles, adding email accounts (passwords/Google sign-in), API keys, Owner pages. Those stay in the app. |
| 3 | Who keeps Kestrel's AI until a date | Teams whose plan is active when the migration runs: Paddle or bKash paid (including `past_due`) → `paid_until`. Access codes → `access_until`. Owner-comped "free" teams with no end date and trials → no date (own AI only). The 3-day grace does not extend the date. |
| 4 | Limits for own key and MCP | Not counted against the monthly AI allowance (Kestrel does not pay). Abuse guard: a rate limit per user/token. AI runs are still logged, so usage pages keep working. |
| 5 | Trial ends | MCP calls are blocked with the plain "choose a plan" message. Tokens are not deleted, so they work again after the user pays. |
| 6 | Old connector source | `/Users/affanibnazad/Documents/Database/quarry-cloud/mcp/src/index.ts` (v1.0.2, last commit 19 Nov 2026). Its 36 tool names match the live connector. It is the reference for tool shapes. |

## 11. Left to the builder

- Exact tool input and output shapes (follow the local connector's).
- File layout under `src/app/api/mcp/` and `src/lib/`.
- The OAuth spike result and so which sign-in is used (report it to Affan in one line).
- Rate-limit numbers.
- Test scripts: real staging data, one per step, in `scripts/verify-*.mjs` style.
