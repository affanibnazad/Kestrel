// Kestrel MCP approval page (/oauth/consent): any app can register with Supabase under any name, so trust comes from
// where the sign-in goes back to, never from the name. Allowed: this computer (Claude Code, Codex, any local MCP app)
// and Claude's own websites over https. Anything else is refused, so a look-alike site cannot collect a Kestrel sign-in.
const HOSTED = new Set(["claude.ai", "claude.com"]);
const LOCAL = new Set(["127.0.0.1", "localhost", "[::1]"]);

export function consentTrust(redirectUri: string): { allowed: boolean; where: string } {
  let u: URL;
  try { u = new URL(redirectUri); } catch { return { allowed: false, where: "an unknown address" }; }
  if (u.protocol === "http:" && LOCAL.has(u.hostname)) return { allowed: true, where: "this computer" };
  if (u.protocol === "https:" && HOSTED.has(u.hostname)) return { allowed: true, where: u.hostname };
  return { allowed: false, where: u.hostname || "an unknown address" };
}
