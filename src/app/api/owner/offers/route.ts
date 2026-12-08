import { NextResponse } from "next/server";
import { currentUser, supabaseServer } from "@/lib/supabase/server";
import { checkAdminMfaAccess } from "@/lib/admin-mfa";
import { billingConfig } from "@/lib/billing/config";
import { archiveDiscount, saveDiscount } from "@/lib/billing/paddle";

// Owner → Offers (database 046 + 20261208d, Kestrel admins only). Saves an offer and makes or changes its Paddle discount,
// deletes one (archived in Paddle first), or syncs one again. Every offer, the creator offer too, is one Paddle discount;
// Kestrel applies it at checkout, so creators need no codes in Paddle. The Paddle key is read on this server from Vault
// (Owner → Payments) and never sent to the browser.
export const maxDuration = 60;

type Offer = { id: string; name: string; code: string | null; kind: "everyone" | "code" | "creators"; amount_type: "percent" | "fixed"; amount: number;
  duration: "once" | "repeating" | "forever"; months: number | null; plans: string[]; starts_at: string | null; ends_at: string | null; max_uses: number | null;
  active: boolean; paddle_discount_id: string | null };
type Admin = { offers: Offer[]; prices: Record<string, string> };
type Body = { action?: string; id?: string; offer?: Partial<Offer> & { plans?: string[] } };

const plain = (e: { message: string } | null | undefined) => e?.message || "Something went wrong.";

export async function POST(req: Request) {
  if (!(await currentUser())) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const sb = await supabaseServer();
  const gate = await checkAdminMfaAccess(sb);
  if (!gate.ok) return NextResponse.json({ error: gate.error }, { status: gate.status });
  const body = await req.json().catch(() => ({})) as Body;

  const state = async () => {
    const { data, error } = await sb.rpc("offers_admin");
    if (error) throw new Error(/offers_admin|schema cache/i.test(error.message) ? "Offers need database 046." : error.message);
    return data as Admin;
  };
  const paddle = async () => {
    const cfg = await billingConfig();
    if ("error" in cfg) return { error: cfg.error };
    if (!cfg.paddle_api_key) return { error: "Add the Paddle API key first (Owner → Payments)." };
    return { env: cfg.paddle_env, key: cfg.paddle_api_key };
  };
  const mark = (id: string, dsc: string, err: string) => sb.rpc("offer_mark_paddle", { o_id: id, dsc, err });

  // Make, change, switch on or off the Paddle discount of one offer.
  const syncOffer = async (id: string) => {
    const a = await state();
    const o = a.offers.find((x) => x.id === id);
    if (!o) return { ok: false, note: "Offer not found." };
    const p = await paddle();
    if ("error" in p) { await mark(id, "", p.error!); return { ok: false, note: p.error! }; }
    // A plan-limited offer must never become an any-plan discount because a plan has no Paddle price: then it is not synced.
    const noPrice = (o.plans ?? []).filter((x) => !a.prices[x]);
    if (o.active && noPrice.length) {
      const err = `No Paddle price is set for ${noPrice.join(", ")} (Owner → Payments), so this plan-limited discount was not made.`;
      if (o.paddle_discount_id) await archiveDiscount(p.env, p.key, o.paddle_discount_id);
      await mark(id, "", err);
      return { ok: false, note: err };
    }
    const r = await saveDiscount(p.env, p.key, o.paddle_discount_id, {
      offerId: o.id, name: o.name, amountType: o.amount_type, amount: o.amount, duration: o.duration, months: o.months,
      priceIds: (o.plans ?? []).map((x) => a.prices[x]).filter(Boolean), endsAt: o.ends_at, active: o.active,
      maxUses: o.kind === "creators" ? null : o.max_uses,
    });
    await mark(id, "id" in r && r.id ? r.id : "", "error" in r && r.error ? r.error : "");
    if ("error" in r && r.error) return { ok: false, note: r.error };
    return { ok: true, note: o.active ? "The discount is ready in Paddle." : "Switched off: its Paddle discount is archived." };
  };

  try {
    if (body.action === "save" && body.offer) {
      const o = body.offer;
      const { data: id, error } = await sb.rpc("offer_save", {
        o_id: o.id ?? null, o_name: String(o.name ?? "").slice(0, 80), o_code: o.code ?? null, o_kind: o.kind, o_amount_type: o.amount_type,
        o_amount: Math.round(Number(o.amount) || 0), o_duration: o.duration, o_months: o.months ?? null,
        o_plans: (o.plans ?? []).filter((p) => ["starter", "pro", "agency"].includes(p)),
        o_starts_at: o.starts_at || null, o_ends_at: o.ends_at || null, o_max_uses: o.max_uses ?? null, o_active: o.active !== false,
      });
      if (error) return NextResponse.json({ error: plain(error) }, { status: 400 });
      const s = await syncOffer(String(id));
      return NextResponse.json({ ok: true, note: s.ok ? `Saved. ${s.note}` : `Saved in Kestrel, but not in Paddle: ${s.note}` });
    }

    if (body.action === "sync" && body.id) {
      const s = await syncOffer(body.id);
      return NextResponse.json(s.ok ? { ok: true, note: s.note } : { error: s.note }, { status: s.ok ? 200 : 400 });
    }

    // Archive in Paddle first: if that fails the offer stays in Kestrel (so a discount is never left working there unseen).
    if (body.action === "delete" && body.id) {
      const a = await state();
      const o = a.offers.find((x) => x.id === body.id);
      if (!o || o.kind === "creators") return NextResponse.json({ error: "Offer not found (the creator offer cannot be deleted, only changed)." }, { status: 400 });
      if (o.paddle_discount_id) {
        const p = await paddle();
        if ("error" in p) return NextResponse.json({ error: `Not deleted: ${p.error}` }, { status: 400 });
        const d = await archiveDiscount(p.env, p.key, o.paddle_discount_id);
        if ("error" in d) return NextResponse.json({ error: `Not deleted, Paddle refused: ${d.error}` }, { status: 400 });
      }
      const { error } = await sb.rpc("offer_delete", { o_id: body.id });
      if (error) return NextResponse.json({ error: plain(error) }, { status: 400 });
      return NextResponse.json({ ok: true, note: "Offer deleted. Its Paddle discount is archived." });
    }
    return NextResponse.json({ error: "Unknown action." }, { status: 400 });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
