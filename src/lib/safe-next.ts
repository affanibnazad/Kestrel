// Where Log in may send a person afterwards (?next=): an App page, or the Kestrel MCP sign-in approval page that
// Claude Code / Codex opened (hosted MCP, 8 Dec 2026). Anything else, including other sites, goes to the App's home.
export function safeNext(next: string | null | undefined): string {
  const n = next ?? "";
  if (/^\/app\?view=[a-z]{2,20}(&connect=1)?$/i.test(n)) return n;
  if (/^\/oauth\/consent\?authorization_id=[A-Za-z0-9_-]{8,128}$/.test(n)) return n;
  return "/app";
}
