import { NextResponse } from "next/server";
import { billingConfig, serverDb } from "@/lib/billing/config";
import { executePayment, queryPayment } from "@/lib/billing/bkash";
import { serverSecret } from "@/lib/assistant-server";

// bKash sends the customer back here: ?payment=<Kestrel payment id>&paymentID=...&status=success|failure|cancel.
// The status in the address is only a hint. Kestrel executes the payment on bKash's server, and the database checks
// that bKash's payment id and amount match the payment Kestrel started (database 20261207c).
export async function GET(request: Request) {
  const url = new URL(request.url), back = (m: string) => NextResponse.redirect(new URL(`/app?view=plan&billing=${m}`, url.origin), 303);
  const payment = url.searchParams.get("payment") ?? "", paymentID = url.searchParams.get("paymentID") ?? "", status = url.searchParams.get("status") ?? "";
  if (!/^[0-9a-f-]{36}$/.test(payment) || !/^[A-Za-z0-9]{6,80}$/.test(paymentID)) return back("failed");
  const db = serverDb(), secret = serverSecret();
  if (status !== "success") {
    await db.rpc("bkash_not_paid", { server_secret: secret, p_payment: payment, p_ref: paymentID, p_status: status === "cancel" ? "cancel" : "failure" });
    return back(status === "cancel" ? "bkash-cancelled" : "bkash-failed");
  }
  const cfg = await billingConfig();
  if ("error" in cfg || !cfg.bkash) return back("not-ready");

  let r = await executePayment(cfg.bkash, paymentID);
  // A reload or a slow answer: execute may fail although the money moved. Ask bKash what happened.
  if ("error" in r || r.status !== "Completed") {
    const q = await queryPayment(cfg.bkash, paymentID);
    if (!("error" in q)) r = q;
  }
  if ("error" in r) { console.error("billing: bkash execute failed", r.error); return back("bkash-failed"); }
  if (r.status !== "Completed" || !r.trxID || r.invoice !== payment) {
    await db.rpc("bkash_not_paid", { server_secret: secret, p_payment: payment, p_ref: paymentID, p_status: "failure" });
    return back("bkash-failed");
  }
  const saved = await db.rpc("bkash_paid", { server_secret: secret, p_payment: payment, p_ref: paymentID, p_trx: r.trxID, p_amount_minor: r.amountMinor, p_raw: r.raw });
  if (saved.error) {
    // The money moved but Kestrel could not record it: logged with the receipt number so it can be fixed by hand.
    console.error("billing: bkash paid but not saved", { payment, trxID: r.trxID, error: saved.error.message });
    return back("bkash-check");
  }
  return back("thanks");
}
