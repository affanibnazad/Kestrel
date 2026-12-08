import { after, NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";
import { sameOrigin } from "@/lib/billing/same-origin";
import { sendAcceptAlert } from "@/lib/proposal-alert";

// The client accepts a proposal from /p/<token> (database 20261208a/b). Only a POST from Kestrel's own page counts.
// After the answer is sent, the team gets an email (database 20261208g, lib/proposal-alert.ts), once per proposal.
export async function POST(request: Request) {
  if (!sameOrigin(request)) return NextResponse.json({ error: "Accept from the proposal page." }, { status: 403 });
  const body = (await request.json().catch(() => ({}))) as { token?: unknown; name?: unknown; version?: unknown };
  const token = typeof body.token === "string" && /^[0-9a-f]{64}$/.test(body.token) ? body.token : "";
  const name = typeof body.name === "string" ? body.name.slice(0, 200) : "";
  const version = typeof body.version === "string" ? body.version.slice(0, 64) : "";
  if (!token) return NextResponse.json({ ok: false, status: "missing" });
  const sb = await supabaseServer();
  const { data, error } = await sb.rpc("accept_proposal", { p_token: token, p_name: name, p_version: version });
  if (error) return NextResponse.json({ error: /name/i.test(error.message) ? "Type your name to accept." : "Could not accept just now. Try again in a minute." }, { status: 400 });
  const r = data as { ok?: boolean; status?: string } | null;
  if (r?.ok && r.status === "accepted") {
    const origin = new URL(request.url).origin;
    after(() => sendAcceptAlert(token, origin).catch((e) => console.error("proposal alert failed", String(e))));
  }
  return NextResponse.json(data);
}
