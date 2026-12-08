import { NextResponse } from "next/server";
import { currentUser, supabaseServer } from "@/lib/supabase/server";
import { checkAdminMfaAccess } from "@/lib/admin-mfa";

// Owner → Offers (database 046 + 20261208d, Kestrel admins only): save or delete an offer. Nothing is made in Paddle:
// at a card checkout Kestrel adds the team's offer to that checkout as a one-off discount, and a bKash payment is started
// at the lower amount (/api/billing/checkout, database 20261208e).
type Body = { action?: string; id?: string; offer?: {
  id?: string; name?: string; code?: string | null; kind?: string; amount_type?: string; amount?: number; duration?: string; months?: number | null;
  plans?: string[]; starts_at?: string | null; ends_at?: string | null; max_uses?: number | null; active?: boolean;
} };

const plain = (e: { message: string } | null | undefined) => e?.message || "Something went wrong.";

export async function POST(req: Request) {
  if (!(await currentUser())) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const sb = await supabaseServer();
  const gate = await checkAdminMfaAccess(sb);
  if (!gate.ok) return NextResponse.json({ error: gate.error }, { status: gate.status });
  const body = await req.json().catch(() => ({})) as Body;

  if (body.action === "save" && body.offer) {
    const o = body.offer;
    const { error } = await sb.rpc("offer_save", {
      o_id: o.id ?? null, o_name: String(o.name ?? "").slice(0, 80), o_code: o.code ?? null, o_kind: o.kind, o_amount_type: o.amount_type,
      o_amount: Math.round(Number(o.amount) || 0), o_duration: o.duration, o_months: o.months ?? null,
      o_plans: (o.plans ?? []).filter((p) => ["starter", "pro", "agency"].includes(p)),
      o_starts_at: o.starts_at || null, o_ends_at: o.ends_at || null, o_max_uses: o.max_uses ?? null, o_active: o.active !== false,
    });
    if (error) return NextResponse.json({ error: plain(error) }, { status: 400 });
    return NextResponse.json({ ok: true, note: "Saved. Card and bKash payments get it from now on." });
  }

  if (body.action === "delete" && body.id) {
    const { error } = await sb.rpc("offer_delete", { o_id: body.id });
    if (error) return NextResponse.json({ error: plain(error) }, { status: 400 });
    return NextResponse.json({ ok: true, note: "Offer deleted." });
  }
  return NextResponse.json({ error: "Unknown action." }, { status: 400 });
}
