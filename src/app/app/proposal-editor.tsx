"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { supabaseBrowser } from "@/lib/supabase/client";
import { askConfirm } from "@/components/dialog";
import { CURRENCIES, checkProposal, formatPrice, type ProposalRow, type ProposalStatus } from "@/lib/proposals";

// Proposals step 1 (database 20261208a/b, design docs/superpowers/specs/2026-12-08-proposals-design.md).
// The "Proposal" block in the lead panel, and the editor that opens beside it. All writes go through the RPCs
// (save_proposal, send_proposal, withdraw_proposal); the table itself is read-only to the browser.

const COLS = "id,lead_id,service_id,title,problem,plan,deliverables,timeline,price,currency,status,token,created_at,sent_at,accepted_at,accepted_name";
const STATE: Record<ProposalStatus, string> = { draft: "Draft", sent: "Sent", accepted: "Accepted", withdrawn: "Withdrawn" };
const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
const linkOf = (token: string) => `${location.origin}/p/${token}`;
const priceText = (p: Pick<ProposalRow, "price" | "currency">) => (p.price === null ? "No price yet" : formatPrice(Number(p.price), p.currency));

type Service = { id: string; name: string; active: boolean | null };
type Form = { id: string | null; service: string; title: string; problem: string; plan: string; items: string; timeline: string; price: string; currency: string };

function Pill({ status }: { status: ProposalStatus }) {
  return <span className={`prop-pill ${status}`}>{STATE[status]}</span>;
}

export default function ProposalBlock({ leadId, matchedService, editable, demo, toast }: {
  leadId: string; matchedService: string | null; editable: boolean; demo: boolean; toast?: (t: string) => void;
}) {
  const [rows, setRows] = useState<ProposalRow[] | null>(demo ? [] : null);
  const [open, setOpen] = useState<ProposalRow | "new" | null>(null);
  const [msg, setMsg] = useState("");

  const load = useCallback(() => {
    if (demo) return Promise.resolve();
    return Promise.resolve(supabaseBrowser().from("proposals").select(COLS).eq("lead_id", leadId).order("created_at", { ascending: false }))
      .then(({ data, error }) => { if (error) setMsg("Could not load proposals."); else setRows((data ?? []) as ProposalRow[]); });
  }, [leadId, demo]);
  useEffect(() => { let live = true; Promise.resolve().then(() => { if (live) load(); }); return () => { live = false; }; }, [load]);

  const say = (t: string) => { if (toast) toast(t); else setMsg(t); };
  const needsTeam = () => { if (demo) { say("This needs a signed-in team."); return true; } return false; };

  async function copyLink(p: ProposalRow) {
    if (!p.token) return;
    await navigator.clipboard.writeText(linkOf(p.token)).catch(() => {});
    say("Link copied.");
  }
  async function withdraw(p: ProposalRow) {
    if (needsTeam()) return;
    if (!(await askConfirm(`Withdraw “${p.title}”? The link then says the proposal is no longer available.`))) return;
    const { error } = await supabaseBrowser().rpc("withdraw_proposal", { p_id: p.id });
    if (error) { say(error.message || "Could not withdraw."); return; }
    say("Proposal withdrawn.");
    load();
  }

  const [latest, ...older] = rows ?? [];
  return (
    <section className="dr-block prop-block">
      <h3>Proposal</h3>
      {rows === null ? <p className="dr-muted">{msg || "Loading…"}</p> : !latest ? (
        <div className="dr-actions">
          <button type="button" className="btn small go" disabled={!editable && !demo} onClick={() => { if (!needsTeam()) setOpen("new"); }}>Write proposal</button>
        </div>
      ) : (
        <>
          <div className="prop-latest">
            <div className="prop-head"><b>{latest.title}</b><Pill status={latest.status} /></div>
            <p className="dr-muted">{priceText(latest)}
              {latest.status === "accepted" && latest.accepted_name && latest.accepted_at ? ` · Accepted by ${latest.accepted_name}, ${day(latest.accepted_at)}` : ""}</p>
          </div>
          <div className="dr-actions">
            <button type="button" className="btn small glass" onClick={() => setOpen(latest)}>{latest.status === "accepted" || latest.status === "withdrawn" || !editable ? "View" : "Edit"}</button>
            {latest.token && latest.status === "sent" ? <button type="button" className="btn small glass" onClick={() => copyLink(latest)}>Copy link</button> : null}
            {editable && (latest.status === "draft" || latest.status === "sent") ? <button type="button" className="btn small glass" onClick={() => withdraw(latest)}>Withdraw</button> : null}
            {editable && (latest.status === "accepted" || latest.status === "withdrawn") ? <button type="button" className="btn small glass" onClick={() => setOpen("new")}>New proposal</button> : null}
          </div>
          {older.length ? (
            <ul className="prop-older">
              {older.map((p) => (
                <li key={p.id}><button type="button" className="link-btn" onClick={() => setOpen(p)}>{p.title}</button><span>{STATE[p.status]} · {priceText(p)}</span></li>
              ))}
            </ul>
          ) : null}
        </>
      )}
      {msg && rows !== null ? <p className="dr-muted" role="status">{msg}</p> : null}
      {open ? (
        <ProposalEditor leadId={leadId} matchedService={matchedService} start={open === "new" ? null : open} editable={editable}
          onClose={() => setOpen(null)} onSaved={() => load()} say={say} />
      ) : null}
    </section>
  );
}

function ProposalEditor({ leadId, matchedService, start, editable, onClose, onSaved, say }: {
  leadId: string; matchedService: string | null; start: ProposalRow | null; editable: boolean;
  onClose: () => void; onSaved: () => void; say: (t: string) => void;
}) {
  const locked = !editable || start?.status === "accepted" || start?.status === "withdrawn";
  const [form, setForm] = useState<Form>(() => ({
    id: start?.id ?? null, service: start ? (start.service_id ?? "") : (matchedService ?? ""), title: start?.title ?? "", problem: start?.problem ?? "", plan: start?.plan ?? "",
    items: (start?.deliverables ?? []).join("\n"), timeline: start?.timeline ?? "", price: start?.price === null || start?.price === undefined ? "" : String(start.price),
    currency: start?.currency ?? "USD",
  }));
  const [token, setToken] = useState(start?.token ?? null);
  const [services, setServices] = useState<Service[]>([]);
  const [busy, setBusy] = useState<"" | "ai" | "save" | "link">("");
  const [err, setErr] = useState("");

  useEffect(() => {
    let live = true;
    Promise.resolve(supabaseBrowser().from("offer_profiles").select("id,name,active").order("name")).then(({ data }) => {
      if (!live) return;
      const list = (data ?? []) as Service[];
      setServices(list);
      if (!start) setForm((f) => (f.service || !list.length ? f : { ...f, service: (list.find((s) => s.active !== false) ?? list[0]).id }));
    });
    return () => { live = false; };
  }, [start]);

  // Keyboard, like the lead panel: Escape closes only this editor, Tab stays inside it.
  const box = useRef<HTMLElement>(null);
  const close = useRef(onClose);
  useEffect(() => { close.current = onClose; }, [onClose]);
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    box.current?.focus();
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.stopPropagation(); close.current(); return; }
      if (e.key !== "Tab" || !box.current) return;
      e.stopPropagation();
      const items = [...box.current.querySelectorAll<HTMLElement>("button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled])")];
      if (!items.length) return;
      const first = items[0], last = items[items.length - 1];
      if (e.shiftKey && (document.activeElement === first || document.activeElement === box.current)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    window.addEventListener("keydown", key, true);
    return () => { window.removeEventListener("keydown", key, true); before?.focus?.(); };
  }, []);

  const set = (k: keyof Form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => { setErr(""); setForm({ ...form, [k]: e.target.value }); };
  const fields = () => {
    const price = form.price.trim() === "" ? null : Number(form.price.replace(/,/g, ""));
    const deliverables = form.items.split("\n").map((x) => x.trim()).filter(Boolean).slice(0, 12);
    return { title: form.title.trim(), problem: form.problem.trim(), plan: form.plan.trim(), deliverables, timeline: form.timeline.trim(), price, currency: form.currency };
  };

  async function draftWithAi() {
    setBusy("ai"); setErr("");
    const r = await fetch("/api/ai", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ task: "proposal", lead: leadId, service: form.service || undefined }) })
      .then((x) => x.json()).catch(() => null) as { ok?: boolean; error?: string; data?: { title: string; problem: string; plan: string; deliverables: string[]; timeline: string }; service?: string | null } | null;
    setBusy("");
    if (!r?.ok || !r.data) { setErr(r?.error || "Kestrel AI could not write a draft just now. You can still write it yourself."); return; }
    const d = r.data;
    setForm((f) => ({ ...f, service: r.service ?? f.service, title: d.title || f.title, problem: d.problem, plan: d.plan, items: d.deliverables.join("\n"), timeline: d.timeline }));
  }

  // Saves and returns the id, or null with the reason shown.
  async function save(forLink: boolean): Promise<string | null> {
    const p = fields();
    const bad = checkProposal(p, forLink);
    if (bad) { setErr(bad); return null; }
    const { data, error } = await supabaseBrowser().rpc("save_proposal", {
      p_id: form.id, p_lead: leadId, p_service: form.service || null, p_title: p.title, p_problem: p.problem, p_plan: p.plan,
      p_deliverables: p.deliverables, p_timeline: p.timeline, p_price: p.price, p_currency: p.currency,
    });
    if (error || typeof data !== "string") { setErr(error?.message || "Could not save."); return null; }
    setForm((f) => ({ ...f, id: data }));
    onSaved();
    return data;
  }

  async function onSave() {
    setBusy("save");
    const id = await save(Boolean(token)); // once the link exists, the price must stay (database 20261208c)
    setBusy("");
    if (id) say("Proposal saved.");
  }

  async function getLink() {
    setBusy("link");
    const id = await save(true);
    if (!id) { setBusy(""); return; }
    const { data, error } = await supabaseBrowser().rpc("send_proposal", { p_id: id });
    setBusy("");
    if (error || typeof data !== "string") { setErr(error?.message || "Could not make the link."); return; }
    setToken(data);
    onSaved();
    await navigator.clipboard.writeText(linkOf(data)).catch(() => {});
    say("Link copied. Send it to the client.");
  }

  const off = locked || Boolean(busy);
  return createPortal(
    <div className="drawer-wrap prop-ed-wrap" onClick={onClose}>
      <aside ref={box} tabIndex={-1} className="drawer prop-ed" role="dialog" aria-modal="true" aria-label="Proposal" onClick={(e) => e.stopPropagation()}>
        <header className="dr-head">
          <div><h2>{locked ? "Proposal" : form.id ? "Edit proposal" : "New proposal"}</h2>
            {start?.status ? <p><Pill status={start.status} /></p> : null}</div>
          <button type="button" className="btn small glass" onClick={onClose}>Close</button>
        </header>
        {start?.status === "accepted" && start.accepted_name && start.accepted_at
          ? <p className="prop-ed-done">Accepted by {start.accepted_name}, {day(start.accepted_at)}.</p> : null}
        {start?.status === "sent" && !locked ? <p className="dr-muted">The client sees your changes on the same link after you save.</p> : null}
        <div className="prop-ed-form">
          <label className="in"><span>Service</span>
            <select value={form.service} disabled={off} onChange={set("service")}>
              <option value="">No service</option>
              {services.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select></label>
          <label className="in"><span>Title</span><input value={form.title} maxLength={120} disabled={off} onChange={set("title")} /></label>
          <label className="in"><span>The problem</span><textarea rows={3} value={form.problem} maxLength={2000} disabled={off} onChange={set("problem")} /></label>
          <label className="in"><span>What we&apos;ll do</span><textarea rows={4} value={form.plan} maxLength={2000} disabled={off} onChange={set("plan")} /></label>
          <label className="in"><span>What you get <em>one per line</em></span><textarea rows={4} value={form.items} disabled={off} onChange={set("items")} /></label>
          <label className="in"><span>Timeline</span><input value={form.timeline} maxLength={2000} disabled={off} onChange={set("timeline")} /></label>
          <div className="prop-ed-price">
            <label className="in"><span>Price</span><input value={form.price} inputMode="decimal" disabled={off} onChange={set("price")} /></label>
            <label className="in"><span>Currency</span>
              <select value={form.currency} disabled={off} onChange={set("currency")}>{CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}</select></label>
          </div>
        </div>
        {err ? <p className="prop-ed-err" role="alert">{err}</p> : null}
        <div className="dr-actions">
          {locked ? (token && start?.status !== "withdrawn" ? <button type="button" className="btn small glass" onClick={async () => { await navigator.clipboard.writeText(linkOf(token)).catch(() => {}); say("Link copied."); }}>Copy link</button> : null) : (
            <>
              <button type="button" className="btn small glass" disabled={Boolean(busy)} onClick={draftWithAi}>{busy === "ai" ? "Writing…" : "Draft with Kestrel AI"}</button>
              <button type="button" className="btn small glass" disabled={Boolean(busy)} onClick={onSave}>{busy === "save" ? "Saving…" : "Save"}</button>
              <button type="button" className="btn small go" disabled={Boolean(busy)} onClick={getLink}>{busy === "link" ? "Getting link…" : token ? "Save and copy link" : "Get link"}</button>
            </>
          )}
        </div>
      </aside>
    </div>,
    document.body,
  );
}
