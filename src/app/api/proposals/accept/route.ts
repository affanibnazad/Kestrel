import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";
import { sameOrigin } from "@/lib/billing/same-origin";

// The client accepts a proposal from /p/<token> (database 20261208a/b). Only a POST from Kestrel's own page counts.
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
  return NextResponse.json(data);
}
