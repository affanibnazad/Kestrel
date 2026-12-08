# Page Rules 05: Kestrel AI

Kestrel AI spec pending. See docs/ADMIN_PORTAL_PLAN.md section 8.

## Kestrel MCP (hosted, 8 Dec 2026)

Spec: `docs/superpowers/specs/2026-12-08-own-ai-and-hosted-mcp-design.md`.

| Element | Rule |
|---|---|
| **Address** | `https://kestrelleads.com/api/mcp`. Claude Code: `claude mcp add --transport http kestrel <address>`. Codex: `url = "<address>"` in `~/.codex/config.toml`, then `codex mcp login kestrel`. Claude: Settings → Connectors → Add custom connector. |
| **Sign-in** | The AI app opens the browser. Supabase's OAuth server sends the person to `/oauth/consent`. Signed out → Log in, then back. The page shows the app's self-chosen name as "An app calling itself …" and where it runs. |
| **Who may connect** | Only apps that return the sign-in to this computer (127.0.0.1, localhost, [::1]) or to https claude.ai / claude.com (`src/lib/consent-trust.ts`). Any other address: "Kestrel does not allow this app", Cancel only. |
| **Plans** | Every plan, including the free trial. An ended trial or plan still connects, but every tool answers "Your Kestrel plan has ended". |
| **Tools** | The same 36 tools as the Kestrel Connect program (`src/lib/mcp/tools.ts`). Row-level security plus team pinning: only the person's current team. |
| **Settings** | Settings → Connections → Kestrel MCP: the address first, then Claude Code / Codex / Claude lines, then "Older way: the Kestrel Connect program". |
