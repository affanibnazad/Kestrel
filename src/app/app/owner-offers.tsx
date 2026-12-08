"use client";

import { askConfirm } from "@/components/dialog";
import { useCallback, useEffect, useState } from "react";
import { ChevronDown } from "lucide-react";
import { OwModal } from "./owner-ui";
import { supabaseBrowser } from "@/lib/supabase/client";
import { Tip } from "@/components/ui";
import { PLANS } from "@/lib/plans";
import { offerText } from "@/lib/offers";

// Owner → Offers (Kestrel admins, database 046 + 20261208d). Make offers without touching code or Paddle:
// "Everyone" (pricing page + applied at checkout), "Code" (typed at sign-up or on the Plan page), and the one "Creators"
// offer every creator's code gives. Kestrel makes each offer as a Paddle discount (with the Paddle key from Owner →
// Payments) and adds it to the team's card checkout.
type Kind = "everyone" | "code" | "creators";
type Offer = { id: string; name: string; code: string | null; kind: Kind; amount_type: "percent" | "fixed"; amount: number; duration: "once" | "repeating" | "forever";
  months: number | null; plans: string[]; starts_at: string | null; ends_at: string | null; max_uses: number | null; active: boolean; live: boolean;
  paddle_discount_id: string | null; paddle_synced_at: string | null; paddle_error: string | null; uses: number; paying: number };
type Creator = { id: string; name: string; code: string; status: string };
type Data = { offers: Offer[]; creators: Creator[] };
type Draft = Omit<Offer, "live" | "paddle_discount_id" | "paddle_synced_at" | "paddle_error" | "uses" | "paying" | "id"> & { id: string | null };

const KIND_NAME: Record<Kind, string> = { everyone: "Everyone", code: "Code only", creators: "Creators" };
const HELP = {
  page: "Make discounts here. Kestrel makes the same discount in Paddle and adds it to the team's card checkout, so the customer sees the lower price. A Paddle sandbox key (Owner → Payments) makes test discounts.",
  kind: "Everyone: shown on the pricing page and applied at checkout by itself (one at a time). Code only: people type the code at sign-up or on the Plan page. Creators: the discount every creator's code gives.",
  duration: "Once: only the first payment. For N months: every payment for that many months. Forever: every payment.",
  plans: "Leave all unticked for every plan.",
  creators: "Each creator's own code gives this discount. Kestrel adds it to the card checkout of every team that came through a creator.",
};
const toLocal = (s: string | null) => (s ? new Date(new Date(s).getTime() - new Date(s).getTimezoneOffset() * 60000).toISOString().slice(0, 16) : "");
const fromLocal = (s: string) => (s ? new Date(s).toISOString() : null);
const EMPTY: Draft = { id: null, name: "", code: "", kind: "code", amount_type: "percent", amount: 20, duration: "repeating", months: 3, plans: [], starts_at: null, ends_at: null, max_uses: null, active: true };


export default function OwnerOffers({ toast }: { toast: (t: string) => void }) {
  const [d, setD] = useState<Data | null>(null);
  const [missing] = useState("");
  const [busy, setBusy] = useState("");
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
  async function saveDraft(e: React.FormEvent) {
    e.preventDefault();
    if (!draft) return;
    if (await post({ action: "save", offer: draft }, "save")) setDraft(null);
  }
  async function remove(o: Offer) {
    if (!await askConfirm(`Delete “${o.name}”? Its code ${o.code} stops working, and its Paddle discount is archived.`)) return;
    post({ action: "delete", id: o.id }, "delete");
  }

  if (missing) return <p className="ow-muted">{missing}</p>;
  if (!d) return <p className="ow-muted">Loading offers…</p>;
  const creatorOffer = d.offers.find((o) => o.kind === "creators");
  const others = d.offers.filter((o) => o.kind !== "creators");
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setDraft((x) => (x ? { ...x, [k]: v } : x));
  // The offer's state in Paddle, with "Try again" when it is not made or had a problem.
  const paddle = (o: Offer) => (
    <>{o.paddle_error ? <span className="ow-tag t-red" title={o.paddle_error}><i />Problem</span> : !o.active ? "—" : o.paddle_discount_id ? <span className="ow-tag t-green"><i />Ready</span> : <span className="ow-tag t-orange"><i />Not made</span>}
      {o.paddle_error || (!o.paddle_discount_id && o.active) ? <small><button type="button" className="ow-link" disabled={Boolean(busy)} onClick={() => post({ action: "sync", id: o.id }, "sync")}>Try again</button></small> : null}</>
  );
  const sel = (children: React.ReactNode, value: string, onChange: (v: string) => void, disabled = false) => (
    <span className="ow-select"><select value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)}>{children}</select><ChevronDown size={16} className="ow-caret" aria-hidden="true" /></span>
  );

  return (
    <>
      <p className="ow-note">Make discounts here. Kestrel makes the same discount in Paddle and adds it at checkout, so the price matches. <Tip text={HELP.page} /></p>

      {creatorOffer ? (
        <section className="ow-panel">
          <div className="ow-ph">
            <h2>Creator discount <Tip text={HELP.creators} /></h2>
            <span className="ow-acts">
              <button type="button" className="ow-btn sm" disabled={Boolean(busy)} onClick={() => setDraft({ ...creatorOffer })}>Change</button>
            </span>
          </div>
          <p className="ow-note">Every creator code gives <b>{offerText(creatorOffer)}</b>.</p>
          <p className="ow-muted">{d.creators.length} creators · Paddle: {paddle(creatorOffer)}</p>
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
              <thead><tr><th>Offer</th><th>Who</th><th>Discount</th><th>Dates</th><th className="num">Used</th><th>Paddle</th><th><span className="sr-only">Actions</span></th></tr></thead>
              <tbody>{others.map((o) => (
                <tr key={o.id}>
                  <td><b>{o.name}</b><small className="ow-mono">{o.code}</small></td>
                  <td>{KIND_NAME[o.kind]}<small><span className={`ow-tag t-${o.live ? "green" : "none"}`}><i />{o.live ? "Live" : o.active ? "Not live now" : "Off"}</span></small></td>
                  <td className="wrap">{offerText(o)}<small>{o.plans.length ? o.plans.map((p) => PLANS.find((x) => x.id === p)?.name ?? p).join(", ") : "All plans"}</small></td>
                  <td>{o.starts_at ? `From ${new Date(o.starts_at).toLocaleDateString()}` : "Now"}<small>{o.ends_at ? `to ${new Date(o.ends_at).toLocaleDateString()}` : "No end"}</small></td>
                  <td className="num">{o.uses}{o.max_uses ? ` / ${o.max_uses}` : ""}<small>{o.paying} paying</small></td>
                  <td>{paddle(o)}</td>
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
