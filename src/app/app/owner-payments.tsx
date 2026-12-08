"use client";

import { useCallback, useEffect, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { Tip } from "@/components/ui";
import { askConfirm } from "@/components/dialog";

// Owner → Payments (database 20261207d): Paddle keys, prices, and the latest payments. Keys go to Supabase Vault and are
// never shown again; only their last 4 characters are.
type Price = { plan: string; provider: "paddle" | "bkash"; months: number; currency: "USD" | "BDT"; amount_minor: number; usd_cents: number; paddle_price_id: string | null; active: boolean };
type Recent = { id: string; receipt: string | null; created_at: string; provider: string; plan: string; months: number; currency: string; amount_minor: number; status: string; test_mode: boolean; team: string };
type Admin = {
  paddle_env: "sandbox" | "live"; paddle_api_last4: string | null; paddle_hook_last4: string | null; paddle_client_token: string | null;
  bkash_env: "sandbox" | "live"; bkash_last4: string | null; prices: Price[]; recent: Recent[];
};
const PLAN = (p: string) => p[0].toUpperCase() + p.slice(1);
const show = (minor: number, cur: string) => (cur === "USD" ? `$${(minor / 100).toFixed(minor % 100 ? 2 : 0)}` : `৳${(minor / 100).toLocaleString()}`);
const STATUS_TONE: Record<string, string> = { paid: "green", refunded: "orange", failed: "red", cancelled: "none", pending: "blue" };

export default function OwnerPayments({ toast }: { toast: (t: string) => void }) {
  const [data, setData] = useState<Admin | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState("");
  const [keys, setKeys] = useState({ paddle_api: "", paddle_hook: "", paddle_client: "" });
  const [edit, setEdit] = useState<Record<string, { amount: string; priceId: string }>>({});
  const [bk, setBk] = useState({ env: "sandbox", app_key: "", app_secret: "", username: "", password: "" });

  async function saveBkash(e: React.FormEvent) {
    e.preventDefault();
    setBusy("bkash");
    const { error } = await supabaseBrowser().rpc("set_billing_key", { which: "bkash", value: JSON.stringify({ ...bk, app_key: bk.app_key.trim(), username: bk.username.trim() }) });
    setBusy("");
    if (error) { toast(error.message); return; }
    setBk({ env: bk.env, app_key: "", app_secret: "", username: "", password: "" });
    toast("bKash details saved."); void load();
  }

  async function refund(r: Recent) {
    if (!(await askConfirm(`Refund ${show(r.amount_minor, r.currency)} to ${r.team} through bKash? Their paid time is shortened by ${r.months} month${r.months > 1 ? "s" : ""}.`, { ok: "Refund", danger: true }))) return;
    setBusy(`refund:${r.id}`);
    const res = await fetch("/api/billing/bkash/refund", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ payment: r.id }) });
    const j = (await res.json().catch(() => ({}))) as { error?: string; refund?: string };
    setBusy("");
    toast(res.ok ? `Refunded. bKash refund number ${j.refund}.` : j.error || "The refund failed.");
    void load();
  }

  const load = useCallback(async () => {
    const { data, error } = await supabaseBrowser().rpc("billing_admin");
    if (error) { setErr(/billing_admin|schema cache|does not exist/i.test(error.message) ? "Payments need database update 20261207d_billing_core.sql." : error.message); return; }
    setData(data as Admin); setErr("");
  }, []);
  useEffect(() => { Promise.resolve().then(load); }, [load]);

  async function saveKey(which: keyof typeof keys | "bkash", value: string) {
    setBusy(which);
    const { error } = await supabaseBrowser().rpc("set_billing_key", { which, value: value.trim() });
    setBusy("");
    if (error) { toast(error.message); return; }
    if (which !== "bkash") setKeys((k) => ({ ...k, [which]: "" }));
    toast(value.trim() ? "Saved." : "Removed.");
    void load();
  }

  async function savePrice(p: Price) {
    const id = `${p.provider}:${p.plan}:${p.months}`, e = edit[id];
    if (!e) return;
    const amount = Math.round(Number(e.amount) * 100);
    if (!Number.isFinite(amount) || amount <= 0) { toast("Enter a price above zero."); return; }
    setBusy(id);
    const { error } = await supabaseBrowser().rpc("set_plan_price", {
      p_plan: p.plan, p_provider: p.provider, p_months: p.months, p_amount_minor: amount, p_usd_cents: p.usd_cents,
      p_paddle_price_id: e.priceId, p_active: p.active,
    });
    setBusy("");
    if (error) { toast(error.message); return; }
    setEdit((x) => { const n = { ...x }; delete n[id]; return n; });
    toast("Price saved."); void load();
  }

  if (err) return <p className="ow-muted">{err}</p>;
  if (!data) return <p className="ow-muted">Loading payment settings…</p>;
  const paddleReady = Boolean(data.paddle_api_last4 && data.paddle_hook_last4 && data.paddle_client_token);
  const paddlePrices = data.prices;
  const keyRows: { id: keyof typeof keys; label: string; saved: string | null; hint: string }[] = [
    { id: "paddle_api", label: "API key", saved: data.paddle_api_last4 ? `••••${data.paddle_api_last4}` : null, hint: "pdl_sdbx_apikey_… or pdl_live_apikey_…" },
    { id: "paddle_hook", label: "Webhook secret", saved: data.paddle_hook_last4 ? `••••${data.paddle_hook_last4}` : null, hint: "pdl_ntfset_…" },
    { id: "paddle_client", label: "Client-side token", saved: data.paddle_client_token, hint: "test_… or live_…" },
  ];

  return (
    <>
      <section className="ow-panel">
        <div className="ow-ph">
          <h2>Paddle: card payments in US dollars <Tip text="Paddle charges the card, adds VAT or sales tax, sends the receipt and pays you out. Make the keys in Paddle → Developer tools. A sandbox key means test mode: no real money moves." /></h2>
          <span className={`ow-tag t-${paddleReady ? (data.paddle_env === "live" ? "green" : "blue") : "orange"}`}><i />{paddleReady ? (data.paddle_env === "live" ? "Live" : "Test mode") : "Not set up"}</span>
        </div>
        <p className="ow-note">In Paddle, set the default payment link to <code>https://kestrelleads.com/pay</code> and the notification address to <code>https://kestrelleads.com/api/billing/paddle</code>.</p>
        {keyRows.map((k) => (
          <form key={k.id} className="ow-inline" onSubmit={(e) => { e.preventDefault(); void saveKey(k.id, keys[k.id]); }}>
            <label className="ow-field ow-fill">
              <span>{k.label}{k.saved ? ` (saved: ${k.saved})` : ""}</span>
              <input className="ow-input" type={k.id === "paddle_client" ? "text" : "password"} value={keys[k.id]} autoComplete="new-password" spellCheck={false}
                onChange={(e) => setKeys((x) => ({ ...x, [k.id]: e.target.value }))} placeholder={k.saved ? "Paste a new one to replace it" : k.hint} />
            </label>
            <button type="submit" className="ow-btn primary" disabled={Boolean(busy) || keys[k.id].trim().length < 8}>{busy === k.id ? "Saving…" : "Save"}</button>
            {k.saved ? <button type="button" className="ow-link bad" disabled={Boolean(busy)} onClick={() => void saveKey(k.id, "")}>Remove</button> : null}
          </form>
        ))}
      </section>

      <section className="ow-panel">
        <div className="ow-ph">
          <h2>bKash: payments in taka <Tip text="bKash plans are prepaid for 1, 3 or 12 months: bKash cannot charge a wallet by itself. The four details come from bKash when your merchant account is approved; bKash gives separate sandbox details for testing." /></h2>
          <span className={`ow-tag t-${data.bkash_last4 ? (data.bkash_env === "live" ? "green" : "blue") : "orange"}`}><i />{data.bkash_last4 ? (data.bkash_env === "live" ? "Live" : "Test mode") : "Not set up"}</span>
        </div>
        {data.bkash_last4 ? <p className="ow-note">Saved: app key ending {data.bkash_last4}. Fill all four fields again to replace them.</p> : null}
        <form className="ow-inline" onSubmit={saveBkash}>
          <label className="ow-field"><span>Mode</span>
            <select className="ow-input" value={bk.env} onChange={(e) => setBk((x) => ({ ...x, env: e.target.value }))}>
              <option value="sandbox">Sandbox (test)</option><option value="live">Live</option>
            </select></label>
          {(["app_key", "app_secret", "username", "password"] as const).map((f) => (
            <label key={f} className="ow-field ow-fill"><span>{{ app_key: "App key", app_secret: "App secret", username: "Username", password: "Password" }[f]}</span>
              <input className="ow-input" type={f === "app_key" || f === "username" ? "text" : "password"} value={bk[f]} autoComplete="new-password" spellCheck={false}
                onChange={(e) => setBk((x) => ({ ...x, [f]: e.target.value }))} /></label>
          ))}
          <button type="submit" className="ow-btn primary" disabled={Boolean(busy) || !bk.app_key.trim() || !bk.app_secret || !bk.username.trim() || !bk.password}>{busy === "bkash" ? "Saving…" : "Save"}</button>
          {data.bkash_last4 ? <button type="button" className="ow-link bad" disabled={Boolean(busy)} onClick={() => void saveKey("bkash", "")}>Remove</button> : null}
        </form>
      </section>

      <section className="ow-sec">
        <h2>Prices <Tip text="Card prices are charged by Paddle: make one monthly price per plan in Paddle → Catalog, then paste its pri_… id here. The amount here must match Paddle's. bKash prices are charged exactly as set here, in taka." /></h2>
        <div className="ow-panel ow-flush">
          <div className="ow-scroll">
            <table className="ow-table">
              <thead><tr><th>Plan</th><th>How</th><th>Price</th><th>Paddle price id</th><th><span className="sr-only">Actions</span></th></tr></thead>
              <tbody>
                {paddlePrices.map((p) => {
                  const id = `${p.provider}:${p.plan}:${p.months}`, e = edit[id];
                  return (
                    <tr key={id}>
                      <td>{PLAN(p.plan)}</td>
                      <td className="nowrap">{p.provider === "paddle" ? "Card, monthly" : `bKash, ${p.months} month${p.months > 1 ? "s" : ""}`}</td>
                      <td className="nowrap">{e ? <input className="ow-input" inputMode="decimal" value={e.amount} aria-label={p.currency === "USD" ? "Price in dollars" : "Price in taka"} onChange={(x) => setEdit((m) => ({ ...m, [id]: { ...e, amount: x.target.value } }))} /> : show(p.amount_minor, p.currency)}</td>
                      <td className="wrap">{p.provider === "bkash" ? <span className="ow-muted">Not needed</span> : e ? <input className="ow-input" value={e.priceId} placeholder="pri_…" aria-label="Paddle price id" onChange={(x) => setEdit((m) => ({ ...m, [id]: { ...e, priceId: x.target.value.trim() } }))} /> : p.paddle_price_id ?? <span className="ow-muted">Missing: this plan cannot be bought yet</span>}</td>
                      <td className="end"><span className="ow-acts">
                        {e ? <>
                          <button type="button" className="ow-btn sm primary" disabled={Boolean(busy)} onClick={() => void savePrice(p)}>{busy === id ? "Saving…" : "Save"}</button>
                          <button type="button" className="ow-link" onClick={() => setEdit((m) => { const n = { ...m }; delete n[id]; return n; })}>Cancel</button>
                        </> : <button type="button" className="ow-btn sm" onClick={() => setEdit((m) => ({ ...m, [id]: { amount: String(p.amount_minor / 100), priceId: p.paddle_price_id ?? "" } }))}>Edit</button>}
                      </span></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <section className="ow-sec">
        <h2>Latest payments</h2>
        {data.recent.length ? (
          <div className="ow-panel ow-flush">
            <div className="ow-scroll">
              <table className="ow-table">
                <thead><tr><th>When</th><th>Team</th><th>Plan</th><th>Amount</th><th>Status</th><th><span className="sr-only">Actions</span></th></tr></thead>
                <tbody>
                  {data.recent.map((r, i) => (
                    <tr key={r.id ?? i}>
                      <td className="nowrap">{new Date(r.created_at).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</td>
                      <td className="wrap">{r.team}</td>
                      <td className="nowrap">{PLAN(r.plan)}{r.months > 1 ? `, ${r.months} months` : ""} · {r.provider === "paddle" ? "Card" : "bKash"}</td>
                      <td className="nowrap">{show(r.amount_minor, r.currency)}{r.test_mode ? " (test)" : ""}</td>
                      <td><span className={`ow-tag t-${STATUS_TONE[r.status] ?? "none"}`}><i />{r.status === "pending" ? "Started, not paid" : PLAN(r.status)}</span>{r.receipt ? <small>bKash {r.receipt}</small> : null}</td>
                      <td className="end">{r.provider === "bkash" && r.status === "paid" ? <button type="button" className="ow-btn sm" disabled={Boolean(busy)} onClick={() => void refund(r)}>{busy === `refund:${r.id}` ? "Refunding…" : "Refund"}</button> : null}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : <p className="ow-muted">No payments yet.</p>}
      </section>
    </>
  );
}
