// Kestrel MCP approval page (/oauth/consent): any app can register with Supabase under any name, so trust comes from
// where the sign-in goes back to, never from the name. Allowed: this computer (Claude Code, Codex, any local MCP app),
// Claude's own websites over https, and the Claude desktop app. Anything else is refused, so a look-alike site cannot collect a Kestrel sign-in.
const HOSTED = new Set(["claude.ai", "claude.com"]);
const LOCAL = new Set(["127.0.0.1", "localhost", "[::1]"]);

export function consentTrust(redirectUri: string): { allowed: boolean; where: string } {
  let u: URL;
  try { u = new URL(redirectUri); } catch { return { allowed: false, where: "an unknown address" }; }
  if (u.protocol === "http:" && LOCAL.has(u.hostname)) return { allowed: true, where: "this computer" };
  if (u.protocol === "https:" && HOSTED.has(u.hostname)) return { allowed: true, where: u.hostname };
  // The Claude desktop app signs in through its own link, claude://claude.ai/mcp-auth-callback/... (seen 9 Dec 2026),
  // which only the Claude app on this computer opens.
  if (u.protocol === "claude:" && u.hostname === "claude.ai" && u.pathname.startsWith("/mcp-auth-callback/")) return { allowed: true, where: "the Claude app on this computer" };
  return { allowed: false, where: u.hostname || "an unknown address" };
}
