import { SITE } from "./site";

// The hosted MCP's own address (hosted MCP, 8 Dec 2026). It sends the person's sign-in token to Kestrel's own routes and
// names itself in sign-in discovery, so it never trusts the request's Host header. Allowed: kestrelleads.com, an origin
// set in KESTREL_APP_ORIGIN (a staging or preview site), and localhost while developing. Anything else → kestrelleads.com.
export function trustedOrigin(requestUrl: string, env: Record<string, string | undefined> = process.env): string {
  const site = new URL(SITE.url).origin;
  let origin: string;
  try { origin = new URL(requestUrl).origin; } catch { return site; }
  if (origin === site) return origin;
  const extra = (env.KESTREL_APP_ORIGIN ?? "").trim();
  if (extra) { try { if (new URL(extra).origin === origin) return origin; } catch { /* not a URL */ } }
  if (env.NODE_ENV !== "production" && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) return origin;
  return site;
}
