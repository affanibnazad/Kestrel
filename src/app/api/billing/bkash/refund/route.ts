import { NextResponse } from "next/server";
import { currentUser, supabaseServer } from "@/lib/supabase/server";
import { billingConfig, serverDb } from "@/lib/billing/config";
import { refundPayment } from "@/lib/billing/bkash";
import { serverSecret } from "@/lib/assistant-server";

// Owner → Payments → Refund, for one paid bKash payment. Admins only (bkash_refund_info checks).
export async function POST(request: Request) {
  if (!(await currentUser())) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const { payment } = (await request.json().catch(() => ({}))) as { payment?: string };
  if (!payment || !/^[0-9a-f-]{36}$/.test(payment)) return NextResponse.json({ error: "Unknown payment." }, { status: 400 });
  const sb = await supabaseServer();
  const info = await sb.rpc("bkash_refund_info", { p_payment: payment });
  if (info.error) return NextResponse.json({ error: info.error.message }, { status: 403 });
  const p = info.data as { ref: string; trx: string; amount_minor: number };
  const cfg = await billingConfig();
  if ("error" in cfg || !cfg.bkash) return NextResponse.json({ error: "bKash is not set up." }, { status: 400 });
  const r = await refundPayment(cfg.bkash, { paymentID: p.ref, trxID: p.trx, amountMinor: p.amount_minor, reason: "Kestrel refund" });
  if ("error" in r) return NextResponse.json({ error: r.error }, { status: 502 });
  const saved = await serverDb().rpc("bkash_refunded", { server_secret: serverSecret(), p_payment: payment, p_refund_trx: r.refundTrxID, p_raw: r.raw });
  if (saved.error) {
    console.error("billing: bkash refunded but not saved", { payment, refund: r.refundTrxID, error: saved.error.message });
    return NextResponse.json({ error: `bKash refunded it (refund ${r.refundTrxID}), but Kestrel could not record it: ${saved.error.message}` }, { status: 500 });
  }
  return NextResponse.json({ ok: true, refund: r.refundTrxID });
}
