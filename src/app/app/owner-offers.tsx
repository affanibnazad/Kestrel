"use client";

import { askConfirm } from "@/components/dialog";
import { useCallback, useEffect, useState } from "react";
import { ChevronDown } from "lucide-react";
import { OwModal } from "./owner-ui";
import { supabaseBrowser } from "@/lib/supabase/client";
import { Tip } from "@/components/ui";
import { PLANS } from "@/lib/plans";
import { offerText } from "@/lib/offers";

// Owner → Offers (Kestrel admins, database 046). Make offers without touching code or Lemon Squeezy:
// "Everyone" (pricing page + applied at checkout), "Code" (typed at sign-up or on the Plan page), and the one "Creators"
// offer every creator's code gives. Kestrel makes the matching Lemon Squeezy discount codes with the key saved here.
type Kind = "everyone" | "code" | "creators";
type Offer = { id: string; name: string; code: string | null; kind: Kind; amount_type: "percent" | "fixed"; amount: number; duration: "once" | "repeating" | "forever";
  months: number | null; plans: string[]; starts_at: string | null; ends_at: string | null; max_uses: number | null; active: boolean; live: boolean;
  ls_discount_id: string | null; ls_synced_at: string | null; ls_error: string | null; uses: number; paying: number };
type Creator = { id: string; name: string; code: string; status: string; ls_discount_id: string | null; ls_error: string | null };
type Lemon = { has_key: boolean; last4: string | null; store_id: string | null; test_mode: boolean | null; checked_at: string | null; check_ok: boolean | null; check_note: string | null };
type Data = { offers: Offer[]; creators: Creator[]; lemon: Lemon | null };
type Draft = Omit<Offer, "live" | "ls_discount_id" | "ls_synced_at" | "ls_error" | "uses" | "paying" | "id"> & { id: string | null };

const KIND_NAME: Record<Kind, string> = { everyone: "Everyone", code: "Code only", creators: "Creators" };
const HELP = {
  page: "Make discounts here. Kestrel creates the same discount code in Lemon Squeezy, so the price at checkout matches. Lemon Squeezy stays in test mode until you switch it to live.",
  key: "Lemon Squeezy → Settings → API → API keys → Create. Use the test-mode key until you go live. It is stored encrypted; only the last 4 characters are shown.",
  kind: "Everyone: shown on the pricing page and applied at checkout by itself (one at a time). Code only: people type the code at sign-up or on the Plan page. Creators: the discount every creator's code gives.",
  duration: "Once: only the first payment. For N months: every payment for that many months. Forever: every payment.",
  plans: "Leave all unticked for every plan.",
  creators: "Each creator's own code gives this discount. After changing it, click Make creator codes so Lemon Squeezy uses the new amount.",
};
const toLocal = (s: string | null) => (s ? new Date(new Date(s).getTime() - new Date(s).getTimezoneOffset() * 60000).toISOString().slice(0, 16) : "");
const fromLocal = (s: string) => (s ? new Date(s).toISOString() : null);
const EMPTY: Draft = { id: null, name: "", code: "", kind: "code", amount_type: "percent", amount: 20, duration: "repeating", months: 3, plans: [], starts_at: null, ends_at: null, max_uses: null, active: true };


export default function OwnerOffers({ toast }: { toast: (t: string) => void }) {
  const [d, setD] = useState<Data | null>(null);
  const [missing] = useState("");
  const [busy, setBusy] = useState("");
  const [key, setKey] = useState("");
  const [draft, setDraft] = useState<Draft | null>(null);

  const load = useCallback(async () => {
    try {
      const { data, error } = await supabaseBrowser().rpc("offers_admin");
      if (error || !data) {
        setD(null);
        return;
      }
      setD(data as Data);
    } catch {
      setD(null);
    }
  }, []);
  useEffect(() => { Promise.resolve().then(load); }, [load]);

  const post = async (body: Record<string, unknown>, label: string) => {
    setBusy(label);
    const r = await fetch("/api/owner/offers", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })
      .then((x) => x.json()).catch(() => ({ error: "No connection." })) as { ok?: boolean; note?: string; error?: string };
    setBusy("");
    toast(r.error ?? r.note ?? "Done."); load();
    return !r.error;
  };
  async function saveKey() {
    setBusy("key");
    const { error } = await supabaseBrowser().rpc("set_lemon_key", { value: key });
    setBusy("");
    if (error) { toast(error.message); return; }
    setKey(""); toast("Key saved. Testing…"); post({ action: "lemon_test" }, "test");
  }
  async function saveDraft(e: React.FormEvent) {
    e.preventDefault();
    if (!draft) return;
    if (await post({ action: "save", offer: draft }, "save")) setDraft(null);
  }
  async function remove(o: Offer) {
    if (!await askConfirm(`Delete “${o.name}”? Its code ${o.code} stops working, also in Lemon Squeezy.`)) return;
    post({ action: "delete", id: o.id }, "delete");
  }

  if (missing) return <p className="ow-muted">{missing}</p>;
  if (!d) return <p className="ow-muted">Loading offers…</p>;
  const lemon = d.lemon;
  const creatorOffer = d.offers.find((o) => o.kind === "creators");
  const others = d.offers.filter((o) => o.kind !== "creators");
  const unsynced = d.creators.filter((c) => c.status === "active" && !c.ls_discount_id).length;
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setDraft((x) => (x ? { ...x, [k]: v } : x));
  const lemonTone = !lemon?.has_key ? "none" : lemon.check_ok === false ? "red" : lemon.test_mode === false ? "orange" : "green";
  const lemonLabel = !lemon?.has_key ? "No key" : lemon.check_ok === false ? "Test failed" : lemon.test_mode === false ? "Live mode" : "Connected";
  const sel = (children: React.ReactNode, value: string, onChange: (v: string) => void, disabled = false) => (
    <span className="ow-select"><select value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)}>{children}</select><ChevronDown size={16} className="ow-caret" aria-hidden="true" /></span>
  );

  return (
    <>
      <p className="ow-note">Make discounts here. Kestrel makes the same code in Lemon Squeezy, so the price at checkout matches. <Tip text={HELP.page} /></p>

      <section className="ow-panel">
        <div className="ow-ph">
          <h2>Lemon Squeezy connection <Tip text={HELP.key} /></h2>
          <span className={`ow-tag t-${lemonTone}`}><i />{lemonLabel}</span>
        </div>
        <p className="ow-note">{lemon?.has_key ? <>Key ending <b>{lemon.last4}</b>{lemon.check_note ? ` · ${lemon.check_note}` : ""}</> : "No key yet: offers are saved in Kestrel, but their codes are not made in Lemon Squeezy."}</p>
        <div className="ow-inline">
          <label className="ow-field ow-fill"><span>API key</span>
            <input className="ow-input" type="password" value={key} onChange={(e) => setKey(e.target.value)} placeholder={lemon?.has_key ? "Paste a new key to replace it" : "Paste the Lemon Squeezy API key"} autoComplete="off" /></label>
          <button type="button" className="ow-btn primary" disabled={Boolean(busy) || key.trim().length < 40} onClick={saveKey}>{busy === "key" ? "Saving…" : "Save key"}</button>
          {lemon?.has_key ? <button type="button" className="ow-btn" disabled={Boolean(busy)} onClick={() => post({ action: "lemon_test" }, "test")}>{busy === "test" ? "Testing…" : "Test"}</button> : null}
        </div>
        {lemon?.test_mode === false ? <p className="ow-note bad">This is a LIVE-mode key: discounts made now are real.</p> : null}
      </section>

      {creatorOffer ? (
        <section className="ow-panel">
          <div className="ow-ph">
            <h2>Creator discount <Tip text={HELP.creators} /></h2>
            <span className="ow-acts">
              <button type="button" className="ow-btn sm" disabled={Boolean(busy)} onClick={() => setDraft({ ...creatorOffer })}>Change</button>
              <button type="button" className="ow-btn sm primary" disabled={Boolean(busy) || !d.creators.length} onClick={() => post({ action: "sync_creators", all: unsynced === 0 }, "creators")}>
                {busy === "creators" ? "Making…" : unsynced ? `Make creator codes (${unsynced} new)` : "Remake all creator codes"}</button>
            </span>
          </div>
          <p className="ow-note">Every creator code gives <b>{offerText(creatorOffer)}</b>.</p>
          <p className="ow-muted">{d.creators.length} creators · {d.creators.filter((c) => c.ls_discount_id).length} codes in Lemon Squeezy
            {d.creators.some((c) => c.ls_error) ? <> · <span className="ow-bad">{d.creators.find((c) => c.ls_error)?.ls_error}</span></> : null}</p>
        </section>
      ) : null}

      <section className="ow-sec">
        <div className="ow-ph">
          <h2>Offers <small>{others.filter((o) => o.live).length} live</small></h2>
          <button type="button" className="ow-btn sm primary" disabled={Boolean(busy)} onClick={() => setDraft({ ...EMPTY })}>New offer</button>
        </div>
        {others.length ? (
          <div className="ow-panel ow-flush"><div className="ow-scroll">
            <table className="ow-table">
              <thead><tr><th>Offer</th><th>Who</th><th>Discount</th><th>Dates</th><th className="num">Used</th><th>Lemon Squeezy</th><th><span className="sr-only">Actions</span></th></tr></thead>
              <tbody>{others.map((o) => (
                <tr key={o.id}>
                  <td><b>{o.name}</b><small className="ow-mono">{o.code}</small></td>
                  <td>{KIND_NAME[o.kind]}<small><span className={`ow-tag t-${o.live ? "green" : "none"}`}><i />{o.live ? "Live" : o.active ? "Not live now" : "Off"}</span></small></td>
                  <td className="wrap">{offerText(o)}<small>{o.plans.length ? o.plans.map((p) => PLANS.find((x) => x.id === p)?.name ?? p).join(", ") : "All plans"}</small></td>
                  <td>{o.starts_at ? `From ${new Date(o.starts_at).toLocaleDateString()}` : "Now"}<small>{o.ends_at ? `to ${new Date(o.ends_at).toLocaleDateString()}` : "No end"}</small></td>
                  <td className="num">{o.uses}{o.max_uses ? ` / ${o.max_uses}` : ""}<small>{o.paying} paying</small></td>
                  <td>{o.ls_discount_id ? <span className="ow-tag t-green"><i />Ready</span> : o.ls_error ? <span className="ow-tag t-red" title={o.ls_error}><i />Problem</span> : o.active ? <span className="ow-tag t-orange"><i />Not made</span> : "—"}
                    {o.ls_error || (!o.ls_discount_id && o.active) ? <small><button type="button" className="ow-link" disabled={Boolean(busy)} onClick={() => post({ action: "sync", id: o.id }, "sync")}>Try again</button></small> : null}</td>
                  <td className="end"><span className="ow-acts"><button type="button" className="ow-link" onClick={() => setDraft({ ...o })}>Edit</button><button type="button" className="ow-link bad" onClick={() => remove(o)}>Delete</button></span></td>
                </tr>))}</tbody>
            </table>
          </div></div>
        ) : <p className="ow-muted">No offers yet. Everyone pays the normal price; creator codes still give their discount.</p>}
      </section>

      {draft ? (
        <OwModal wide label={draft.id ? "Edit offer" : "New offer"} onClose={() => setDraft(null)}
          title={draft.id ? (draft.kind === "creators" ? "Creator discount" : `Edit “${draft.name}”`) : "New offer"}>
          <form className="ow-stack" onSubmit={saveDraft}>
            {draft.kind !== "creators" ? (
              <div className="ow-fields">
                <label className="ow-field"><span>Name</span><input className="ow-input" value={draft.name} required maxLength={80} placeholder="Black Friday" onChange={(e) => set("name", e.target.value)} /></label>
                <label className="ow-field"><span>Code</span><input className="ow-input ow-mono" value={draft.code ?? ""} required maxLength={20} placeholder="BLACKFRIDAY" onChange={(e) => set("code", e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))} /></label>
                <label className="ow-field ow-span"><span>Who gets it <Tip text={HELP.kind} /></span>
                  {sel(<><option value="code">Code only</option><option value="everyone">Everyone (pricing page)</option></>, draft.kind, (v) => set("kind", v as Kind), Boolean(draft.id))}</label>
              </div>
            ) : null}
            <div className="ow-fields">
              <label className="ow-field"><span>Discount</span><input className="ow-input" type="number" min={1} max={draft.amount_type === "percent" ? 100 : 100000} required
                value={draft.amount_type === "fixed" ? draft.amount / 100 : draft.amount} onChange={(e) => set("amount", draft.amount_type === "fixed" ? Math.round(Number(e.target.value) * 100) : Number(e.target.value))} /></label>
              <label className="ow-field"><span>Type</span>{sel(<><option value="percent">% off</option><option value="fixed">$ off</option></>, draft.amount_type, (v) => set("amount_type", v as Draft["amount_type"]))}</label>
              <label className="ow-field"><span>How long <Tip text={HELP.duration} /></span>{sel(<><option value="once">First payment only</option><option value="repeating">For some months</option><option value="forever">Forever</option></>, draft.duration, (v) => set("duration", v as Draft["duration"]))}</label>
              {draft.duration === "repeating" ? <label className="ow-field"><span>Months</span><input className="ow-input" type="number" min={1} max={36} required value={draft.months ?? 3} onChange={(e) => set("months", Number(e.target.value))} /></label> : <span />}
            </div>
            {draft.kind !== "creators" ? <>
              <fieldset className="ow-checks"><legend>Plans <Tip text={HELP.plans} /></legend>
                {PLANS.map((p) => <label key={p.id} className="ow-check"><input type="checkbox" checked={draft.plans.includes(p.id)} onChange={(e) => set("plans", e.target.checked ? [...draft.plans, p.id] : draft.plans.filter((x) => x !== p.id))} /> {p.name}</label>)}
              </fieldset>
              <div className="ow-fields">
                <label className="ow-field"><span>Starts (optional)</span><input className="ow-input" type="datetime-local" value={toLocal(draft.starts_at)} onChange={(e) => set("starts_at", fromLocal(e.target.value))} /></label>
                <label className="ow-field"><span>Ends (optional)</span><input className="ow-input" type="datetime-local" value={toLocal(draft.ends_at)} onChange={(e) => set("ends_at", fromLocal(e.target.value))} /></label>
                <label className="ow-field"><span>Max teams (optional)</span><input className="ow-input" type="number" min={1} value={draft.max_uses ?? ""} onChange={(e) => set("max_uses", e.target.value ? Number(e.target.value) : null)} /></label>
              </div>
            </> : null}
            <label className="ow-check"><input type="checkbox" checked={draft.active} onChange={(e) => set("active", e.target.checked)} /> On</label>
            <p className="ow-note">Preview: <b>{offerText(draft)}</b>{draft.kind !== "creators" ? ` with code ${draft.code || "…"}` : " for every creator code"}</p>
            <div className="ow-actions">
              <span className="ow-grow" />
              <button type="button" className="ow-btn" onClick={() => setDraft(null)}>Cancel</button>
              <button type="submit" className="ow-btn primary" disabled={Boolean(busy)}>{busy === "save" ? "Saving…" : "Save"}</button>
            </div>
          </form>
        </OwModal>
      ) : null}
    </>
  );
}
