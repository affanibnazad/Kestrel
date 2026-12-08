import { NextResponse } from "next/server";
import { currentUser, supabaseServer } from "@/lib/supabase/server";
import { attachProviderRef, billingConfig } from "@/lib/billing/config";
import { changePlan, checkoutDiscount, createCheckout, type CheckoutDiscount, type Offer } from "@/lib/billing/paddle";
import { createPayment } from "@/lib/billing/bkash";
import { sameOrigin } from "@/lib/billing/same-origin";

// Choose a plan (database 20261207b). Only the team owner pays.
//   provider=paddle (default): a card checkout in US dollars through Paddle, or, for a team that already pays by card,
//   a plan change on the same Paddle subscription.
//   provider=bkash&months=1|3|12: a prepaid bKash payment in taka (database 20261207c).
// The database checks the owner and the price; the browser only names the plan.
// Only a POST from Kestrel's own plan page does anything (7 Dec 2026): a GET (an old link, or a link on another site)
// just opens the plan page, so nobody can be charged or moved to another plan by following a link.
const backTo = (url: URL, m: string) => NextResponse.redirect(new URL(`/app?view=plan${m ? `&billing=${m}` : ""}`, url.origin), 303);
export async function GET(request: Request) {
  return backTo(new URL(request.url), "");
}

export async function POST(request: Request) {
  const url = new URL(request.url), back = (m: string) => backTo(url, m);
  if (!sameOrigin(request)) return back("use-page");
  const form = await request.formData().catch(() => null);
  const plan = String(form?.get("plan") ?? "");
  const provider = String(form?.get("provider") ?? "paddle");
  const months = Number(form?.get("months") ?? "1");
  if (!["starter", "pro", "agency"].includes(plan) || !["paddle", "bkash"].includes(provider) || ![1, 3, 12].includes(months)) return back("unknown-plan");
  const user = await currentUser();
  if (!user) return NextResponse.redirect(new URL("/login", url.origin), 303);

  const sb = await supabaseServer();
  const begun = await sb.rpc("billing_begin", { p_plan: plan, p_provider: provider, p_months: months });
  if (begun.error) {
    const m = begun.error.message;
    return back(/OWNER_ONLY/.test(m) ? "owner-only" : /TOO_MANY/.test(m) ? "too-many" : /CARD_ACTIVE/.test(m) ? "card-active" : /BKASH_ACTIVE/.test(m) ? "bkash-active" : "not-ready");
  }
  const b = begun.data as { payment_id: string; team_id: string; amount_minor: number; paddle_price_id: string; paddle_sub: string | null; paddle_customer: string | null };

  const cfg = await billingConfig();
  // bKash: billing_begin already lowered amount_minor by the team's offer (database 20261208e); bKash charges that.
  if (provider === "bkash") {
    if ("error" in cfg || !cfg.bkash) return back("not-ready");
    const r = await createPayment(cfg.bkash, {
      paymentId: b.payment_id, amountMinor: b.amount_minor, payer: b.team_id.slice(0, 8),
      callbackURL: new URL(`/api/billing/bkash?payment=${b.payment_id}`, url.origin).toString(),
    });
    if ("error" in r) { console.error("billing: bkash create failed", r.error); return back("failed"); }
    const err = await attachProviderRef(b.payment_id, r.paymentID);
    if (err) { console.error("billing: could not save bKash payment id", err); return back("failed"); }
    return NextResponse.redirect(r.url, 303);
  }
  if ("error" in cfg || !cfg.paddle_api_key) return back("not-ready");

  if (b.paddle_sub) {
    const r = await changePlan(cfg.paddle_env, cfg.paddle_api_key, b.paddle_sub, b.paddle_price_id);
    if ("error" in r) { console.error("billing: plan change failed", r.error); return back("failed"); }
    return back("changed");
  }
  // The team's offer (database 20261208d): creator > team's code > offer for everyone. A missing function or a Paddle
  // refusal of the discount never blocks paying: the checkout is made once more without it, and the
  // customer sees the price in Paddle's checkout before paying.
  const offer = await sb.rpc("checkout_offer", { plan });
  if (offer.error) console.error("billing: offer lookup failed", offer.error.message);
  const discount = offer.data ? checkoutDiscount(offer.data as Offer, b.paddle_price_id) : null;
  const key = cfg.paddle_api_key;
  const make = (d: CheckoutDiscount | null) => createCheckout(cfg.paddle_env, key, { priceId: b.paddle_price_id, teamId: b.team_id, paymentId: b.payment_id, customerId: b.paddle_customer, discount: d });
  let r = await make(discount);
  if ("error" in r && discount) { console.error("billing: checkout with discount failed, trying without", r.error); r = await make(null); }
  if ("error" in r) { console.error("billing: checkout failed", r.error); return back("failed"); }
  const err = await attachProviderRef(b.payment_id, r.id);
  // The webhook matches a payment only by this saved id, so without it a card payment could never be recorded: stop here.
  if (err) { console.error("billing: could not save Paddle transaction id", err); return back("failed"); }
  return NextResponse.redirect(r.url, 303);
}
