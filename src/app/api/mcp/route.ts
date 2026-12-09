import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { supabaseServer } from "@/lib/supabase/server";
import { buildKestrelMcp, type Account } from "@/lib/mcp/tools";
import { trustedOrigin } from "@/lib/trusted-origin";

// The hosted Kestrel MCP (8 Dec 2026): Claude Code / Codex connect to https://kestrelleads.com/api/mcp and sign in through
// Kestrel's sign-in (Supabase OAuth server, approval page /oauth/consent). Each request carries the person's sign-in as
// "Authorization: Bearer"; row-level security then works exactly as in the App. No sessions are kept between requests.
export const maxDuration = 60;
const MAX_BODY = 1_000_000;

// No sign-in, or an ended one: tell the AI app where to sign in (MCP authorization spec, RFC 9728).
function signIn(request: Request, why = "Sign in to Kestrel") {
  const origin = trustedOrigin(request.url);
  return new Response(JSON.stringify({ error: "unauthorized", error_description: why }), { status: 401, headers: {
    "content-type": "application/json",
    "www-authenticate": `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource"`,
  } });
}

async function handle(request: Request) {
  const m = /^Bearer\s+([A-Za-z0-9._-]{20,4096})$/.exec(request.headers.get("authorization") ?? "");
  if (!m) return signIn(request);
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY) return Response.json({ error: "Request too large." }, { status: 413 });
  const sb = await supabaseServer();   // uses the same Bearer sign-in
  const { data: { user } } = await sb.auth.getUser(m[1]);
  if (!user) return signIn(request, "Your Kestrel sign-in has ended. Sign in again.");
  const { data: account } = await sb.rpc("my_account");
  if (!(account as Account | null)?.team_id) return signIn(request, "No Kestrel team for this account.");

  const server = buildKestrelMcp(sb, account as Account, { origin: trustedOrigin(request.url), token: m[1], userId: user.id });
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  await server.connect(transport);
  try {
    return await transport.handleRequest(request);
  } finally {
    await server.close().catch(() => {});
  }
}

export const POST = handle;
export const GET = handle;
export const DELETE = handle;
