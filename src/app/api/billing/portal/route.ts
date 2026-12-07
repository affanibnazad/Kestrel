import { NextResponse } from "next/server";
import { currentUser, supabaseServer } from "@/lib/supabase/server";
import { billingConfig } from "@/lib/billing/config";
import { portalUrl } from "@/lib/billing/paddle";

// "Manage billing" for a team that pays by card: a fresh link to Paddle's customer portal (change card, invoices, cancel).
export async function GET(request: Request) {
  const url = new URL(request.url), back = (m: string) => NextResponse.redirect(new URL(`/app?view=plan&billing=${m}`, url.origin), 303);
  const user = await currentUser();
  if (!user) return NextResponse.redirect(new URL("/login", url.origin), 303);
  const sb = await supabaseServer();
  const { data } = await sb.rpc("my_billing_portal_ids");
  const ids = data as { customer: string | null; sub: string | null } | null;
  if (!ids?.customer) return back("owner-only");
  const cfg = await billingConfig();
  if ("error" in cfg || !cfg.paddle_api_key) return back("not-ready");
  const r = await portalUrl(cfg.paddle_env, cfg.paddle_api_key, ids.customer, ids.sub);
  if ("error" in r) { console.error("billing: portal failed", r.error); return back("failed"); }
  return NextResponse.redirect(r.url, 303);
}
