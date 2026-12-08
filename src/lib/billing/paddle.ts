import "server-only";

// Paddle Billing API (https://developer.paddle.com/api-reference/overview): only what Kestrel needs.
// Paddle is the merchant of record: it charges the card, adds VAT or sales tax, sends receipts and pays Kestrel out.
// Card details are typed in Paddle's checkout, never in Kestrel.
const base = (env: "sandbox" | "live") => (env === "live" ? "https://api.paddle.com" : "https://sandbox-api.paddle.com");

type PaddleError = { error?: { code?: string; detail?: string } };

async function call<T>(env: "sandbox" | "live", key: string, path: string, init: { method?: string; body?: unknown } = {}) {
  const res = await fetch(`${base(env)}/${path}`, {
    method: init.method ?? "GET", redirect: "error", signal: AbortSignal.timeout(15_000), cache: "no-store",
    headers: { authorization: `Bearer ${key}`, "content-type": "application/json", accept: "application/json" },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
  const json = (await res.json().catch(() => ({}))) as { data?: T } & PaddleError;
  if (!res.ok || !json.data) {
    return { ok: false as const, error: `Paddle ${res.status}: ${json.error?.detail || json.error?.code || "no details"}`.slice(0, 280) };
  }
  return { ok: true as const, data: json.data };
}

// A new checkout: Paddle makes a transaction for this price, tied to Kestrel's team and payment ids. Its checkout.url is
// Kestrel's /pay page with ?_ptxn=..., where Paddle.js opens the card form.
// discount: the team's offer (database 20261208d), added by Kestrel as a one-off discount on this checkout only.
export async function createCheckout(env: "sandbox" | "live", key: string, o: { priceId: string; teamId: string; paymentId: string; customerId?: string | null; discount?: CheckoutDiscount | null }) {
  const r = await call<{ id: string; checkout?: { url?: string | null } }>(env, key, "transactions", {
    method: "POST",
    body: {
      items: [{ price_id: o.priceId, quantity: 1 }],
      custom_data: { team_id: o.teamId, payment_id: o.paymentId },
      collection_mode: "automatic",
      ...(o.customerId ? { customer_id: o.customerId } : {}),
      ...(o.discount ? { discount: o.discount } : {}),
    },
  });
  if (!r.ok) return { error: r.error };
  if (!r.data.checkout?.url) return { error: "Paddle gave no checkout link. Set the default payment link in Paddle → Checkout settings." };
  return { id: r.data.id, url: r.data.checkout.url };
}

// A Kestrel offer (Owner → Offers) as Paddle's one-off checkout discount. Paddle keeps it on the subscription made from
// this checkout, so "for N months" discounts the first N payments and "forever" every payment.
export type Offer = { name: string; amount_type: "percent" | "fixed"; amount: number; duration: "once" | "repeating" | "forever"; months: number | null };
export type CheckoutDiscount = {
  type: "percentage" | "flat"; amount: string; description: string; currency_code?: "USD"; recur: boolean; maximum_recurring_intervals?: number;
  restrict_to: string[];
};
// priceId: the price of this checkout. The discount only applies to it, so a later plan change on the same subscription
// (changePlan) does not carry the discount to a plan the offer is not for.
export function checkoutDiscount(o: Offer, priceId: string): CheckoutDiscount | null {
  const amount = Math.round(Number(o.amount));
  if (!Number.isFinite(amount) || amount <= 0 || (o.amount_type === "percent" && amount > 100)) return null;
  return {
    // Percent: "20" is 20%. Fixed: US cents, the lowest unit of the currency.
    type: o.amount_type === "percent" ? "percentage" : "flat",
    amount: String(amount),
    description: `Kestrel offer: ${o.name}`.slice(0, 500),
    ...(o.amount_type === "fixed" ? { currency_code: "USD" as const } : {}),
    // Paddle counts the first payment as one of the intervals, the same as Kestrel's "for N months".
    recur: o.duration !== "once",
    ...(o.duration === "repeating" ? { maximum_recurring_intervals: Math.max(1, Math.round(o.months ?? 1)) } : {}),
    restrict_to: [priceId],
  };
}

// A team that already pays by card changes plan: Paddle swaps the price and charges or credits the difference now.
export async function changePlan(env: "sandbox" | "live", key: string, subId: string, priceId: string) {
  const r = await call<{ id: string }>(env, key, `subscriptions/${encodeURIComponent(subId)}`, {
    method: "PATCH",
    body: { items: [{ price_id: priceId, quantity: 1 }], proration_billing_mode: "prorated_immediately" },
  });
  return r.ok ? { ok: true as const } : { error: r.error };
}

// Paddle's customer portal for one customer: change card, see invoices, cancel. The link works for a short time only.
export async function portalUrl(env: "sandbox" | "live", key: string, customerId: string, subId?: string | null) {
  const r = await call<{ urls?: { general?: { overview?: string } } }>(env, key, `customers/${encodeURIComponent(customerId)}/portal-sessions`, {
    method: "POST",
    body: subId ? { subscription_ids: [subId] } : {},
  });
  if (!r.ok) return { error: r.error };
  const url = r.data.urls?.general?.overview;
  return url ? { url } : { error: "Paddle gave no portal link." };
}

// Paddle-Signature: "ts=1671552777;h1=<hex>". The database checks the HMAC; this only splits the header.
export function signatureParts(header: string) {
  const parts = Object.fromEntries(header.split(";").map((p) => p.split("=", 2).map((x) => x.trim())).filter((p) => p.length === 2));
  return { ts: String(parts.ts ?? ""), h1: String(parts.h1 ?? "").toLowerCase() };
}
