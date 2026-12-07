import "server-only";
import type { BkashCreds } from "./config";

// bKash Tokenized Checkout (v1.2.0-beta), mode 0011: the customer is sent to bKash's page, enters wallet number, OTP and
// PIN, and comes back to Kestrel's callback. Kestrel then executes the payment on bKash's server and only gives access
// when bKash answers "Completed" for the right amount. Nothing here charges a wallet without the customer.
const base = (env: "sandbox" | "live") =>
  env === "live" ? "https://tokenized.pay.bka.sh/v1.2.0-beta/tokenized/checkout" : "https://tokenized.sandbox.bka.sh/v1.2.0-beta/tokenized/checkout";

type Json = Record<string, unknown>;
const str = (v: unknown) => (typeof v === "string" ? v : v === undefined || v === null ? "" : String(v));

// One grant token per app key, kept for 50 minutes (bKash tokens last an hour, and bKash limits how often they are made).
const tokens = new Map<string, { token: string; until: number }>();

async function post(url: string, headers: Record<string, string>, body: Json) {
  const res = await fetch(url, {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(30_000), cache: "no-store",
    headers: { "content-type": "application/json", accept: "application/json", ...headers },
    body: JSON.stringify(body),
  });
  const json = (await res.json().catch(() => ({}))) as Json;
  return { status: res.status, json };
}

async function grant(c: BkashCreds): Promise<string | { error: string }> {
  const key = `${c.env}:${c.app_key}`, hit = tokens.get(key);
  if (hit && hit.until > Date.now()) return hit.token;
  const r = await post(`${base(c.env)}/token/grant`, { username: c.username, password: c.password }, { app_key: c.app_key, app_secret: c.app_secret });
  const token = str(r.json.id_token);
  if (!token) return { error: `bKash sign-in failed: ${str(r.json.statusMessage) || str(r.json.msg) || r.status}`.slice(0, 280) };
  tokens.set(key, { token, until: Date.now() + 50 * 60_000 });
  return token;
}

async function call(c: BkashCreds, path: string, body: Json) {
  const t = await grant(c);
  if (typeof t !== "string") return { ok: false as const, error: t.error, json: {} as Json };
  const r = await post(`${base(c.env)}/${path}`, { authorization: t, "x-app-key": c.app_key }, body);
  const code = str(r.json.statusCode);
  // Some bKash answers carry errorCode/errorMessage instead of statusCode.
  const ok = r.status < 400 && (code === "0000" || (!code && !r.json.errorCode));
  return ok ? { ok: true as const, json: r.json } : { ok: false as const, error: `bKash ${code || str(r.json.errorCode) || r.status}: ${str(r.json.statusMessage) || str(r.json.errorMessage) || "no details"}`.slice(0, 280), json: r.json };
}

// BDT poisha → bKash's "999.00".
export const bdt = (minor: number) => (minor / 100).toFixed(2);
export const minorOf = (amount: unknown) => Math.round(Number(str(amount)) * 100);

export async function createPayment(c: BkashCreds, o: { paymentId: string; amountMinor: number; callbackURL: string; payer: string }) {
  const r = await call(c, "create", {
    mode: "0011", payerReference: o.payer.slice(0, 50) || "kestrel", callbackURL: o.callbackURL,
    amount: bdt(o.amountMinor), currency: "BDT", intent: "sale", merchantInvoiceNumber: o.paymentId,
  });
  if (!r.ok) return { error: r.error };
  const id = str(r.json.paymentID), url = str(r.json.bkashURL);
  return id && url.startsWith("https://") ? { paymentID: id, url } : { error: "bKash gave no payment page." };
}

export type BkashResult = { status: string; trxID: string; amountMinor: number; invoice: string; raw: Json };
const result = (j: Json): BkashResult => ({ status: str(j.transactionStatus), trxID: str(j.trxID), amountMinor: minorOf(j.amount), invoice: str(j.merchantInvoiceNumber), raw: j });

export async function executePayment(c: BkashCreds, paymentID: string) {
  const r = await call(c, "execute", { paymentID });
  return r.ok ? result(r.json) : { error: r.error };
}

// After a timeout or an "already executed" answer, the payment's true state.
export async function queryPayment(c: BkashCreds, paymentID: string) {
  const r = await call(c, "payment/status", { paymentID });
  return r.ok ? result(r.json) : { error: r.error };
}

export async function refundPayment(c: BkashCreds, o: { paymentID: string; trxID: string; amountMinor: number; reason: string }) {
  const r = await call(c, "payment/refund", { paymentID: o.paymentID, trxID: o.trxID, amount: bdt(o.amountMinor), sku: "kestrel-plan", reason: o.reason.slice(0, 200) });
  if (!r.ok) return { error: r.error };
  const status = str(r.json.transactionStatus);
  return status === "Completed" ? { refundTrxID: str(r.json.refundTrxID), raw: r.json } : { error: `bKash refund ${status || "not completed"}` };
}
