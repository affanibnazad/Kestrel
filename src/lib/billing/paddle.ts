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
// discountId: the team's offer (database 20261208d), applied by Kestrel; customers cannot type Kestrel's discounts in Paddle.
export async function createCheckout(env: "sandbox" | "live", key: string, o: { priceId: string; teamId: string; paymentId: string; customerId?: string | null; discountId?: string | null }) {
  const r = await call<{ id: string; checkout?: { url?: string | null } }>(env, key, "transactions", {
    method: "POST",
    body: {
      items: [{ price_id: o.priceId, quantity: 1 }],
      custom_data: { team_id: o.teamId, payment_id: o.paymentId },
      collection_mode: "automatic",
      ...(o.customerId ? { customer_id: o.customerId } : {}),
      ...(o.discountId ? { discount_id: o.discountId } : {}),
    },
  });
  if (!r.ok) return { error: r.error };
  if (!r.data.checkout?.url) return { error: "Paddle gave no checkout link. Set the default payment link in Paddle → Checkout settings." };
  return { id: r.data.id, url: r.data.checkout.url };
}

// One Kestrel offer as a Paddle discount (Owner → Offers). No code and not for checkout: only Kestrel applies it, by id,
// so Kestrel's own rules (dates, max paying teams, plans) decide who gets it. Paddle has no delete: off means archived.
export type DiscountInput = {
  offerId: string; name: string; amountType: "percent" | "fixed"; amount: number; duration: "once" | "repeating" | "forever";
  months: number | null; priceIds: string[]; endsAt: string | null; active: boolean; maxUses: number | null;
};
export function discountBody(d: DiscountInput, now = Date.now()) {
  // An offer whose end date has passed is archived (Paddle refuses an end date in the past).
  const ended = d.endsAt ? new Date(d.endsAt).getTime() <= now : false;
  return {
    description: `Kestrel offer: ${d.name}`.slice(0, 500),
    type: d.amountType === "percent" ? "percentage" : "flat",
    // Percent: "20" is 20%. Fixed: US cents, the lowest unit of the currency.
    amount: String(Math.round(d.amount)),
    currency_code: d.amountType === "fixed" ? "USD" : null,
    enabled_for_checkout: false,
    code: null,
    // Paddle counts the first payment as one of the intervals, as Kestrel's "for N months" does.
    recur: d.duration !== "once",
    maximum_recurring_intervals: d.duration === "repeating" ? Math.max(1, d.months ?? 1) : null,
    restrict_to: d.priceIds.length ? d.priceIds : null,
    // "Max teams": Kestrel checks it when a checkout starts; Paddle also stops the discount after that many first payments
    // (renewals do not count), so many checkouts opened at once cannot pass the limit.
    usage_limit: d.maxUses && d.maxUses > 0 ? d.maxUses : null,
    expires_at: d.endsAt && !ended ? new Date(d.endsAt).toISOString() : null,
    custom_data: { kestrel_offer_id: d.offerId },
    status: d.active && !ended ? "active" : "archived",
  };
}

// Make the discount (no id yet) or change it in place (id saved), and switch it on or off.
export async function saveDiscount(env: "sandbox" | "live", key: string, id: string | null, d: DiscountInput) {
  const body = discountBody(d);
  if (!id) {
    const { status, ...create } = body;
    const r = await call<{ id: string }>(env, key, "discounts", { method: "POST", body: create });
    if (!r.ok) return { error: r.error };
    if (status === "archived") {
      const a = await call<{ id: string }>(env, key, `discounts/${encodeURIComponent(r.data.id)}`, { method: "PATCH", body: { status } });
      if (!a.ok) return { id: r.data.id, error: a.error };
    }
    return { id: r.data.id };
  }
  const r = await call<{ id: string }>(env, key, `discounts/${encodeURIComponent(id)}`, { method: "PATCH", body });
  return r.ok ? { id: r.data.id } : { error: r.error };
}

export async function archiveDiscount(env: "sandbox" | "live", key: string, id: string) {
  const r = await call<{ id: string }>(env, key, `discounts/${encodeURIComponent(id)}`, { method: "PATCH", body: { status: "archived" } });
  return r.ok ? { ok: true as const } : { error: r.error };
}

export async function getDiscount(env: "sandbox" | "live", key: string, id: string) {
  return call<{ id: string; status: string; type: string; amount: string; recur: boolean; maximum_recurring_intervals: number | null;
    restrict_to: string[] | null; enabled_for_checkout: boolean; code: string | null }>(env, key, `discounts/${encodeURIComponent(id)}`);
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
