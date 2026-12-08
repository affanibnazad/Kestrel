import { SUPABASE_URL } from "@/lib/supabase/config";
import { trustedOrigin } from "@/lib/trusted-origin";

// Where AI apps learn how to sign in to the hosted Kestrel MCP (RFC 9728). Answers at
// /.well-known/oauth-protected-resource and /.well-known/oauth-protected-resource/api/mcp (clients try both).
// The sign-in server is Kestrel's Supabase Auth (its OAuth 2.1 server); its address stays on supabase.co.
export function GET(request: Request) {
  const origin = trustedOrigin(request.url);
  return Response.json({
    resource: `${origin}/api/mcp`,
    authorization_servers: [`${SUPABASE_URL.replace(/\/+$/, "")}/auth/v1`],
    bearer_methods_supported: ["header"],
    resource_name: "Kestrel",
  }, { headers: { "cache-control": "public, max-age=3600" } });
}
