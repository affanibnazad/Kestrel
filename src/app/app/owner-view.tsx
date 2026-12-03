"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ChevronDown, Copy, Download, Search, X } from "lucide-react";
import { Tip } from "@/components/ui";
import { supabaseBrowser } from "@/lib/supabase/client";
import { planName, type PlanId } from "@/lib/plans";
import AccessView from "./access-view";
import OwnerAi from "./owner-ai";
import OwnerAssistant from "./owner-assistant";
import OwnerGoogle from "./owner-google";
import CreatorsView from "./creators-view";
import OwnerVerifier from "./owner-verifier";
import OwnerOffers from "./owner-offers";
import OwnerUsage from "./owner-usage";
import OwnerHealth from "./owner-health";
import OwnerAudit from "./owner-audit";
import OwnerSecurity from "./owner-security";
import AdminMfaGate from "./admin-mfa-gate";
import { decideAdminMfaGate, type AdminMfaGateState } from "@/lib/admin-mfa";
import OwnerKeys, { type OwnerTabTarget } from "./owner-keys";
import { csvCell } from "@/lib/csv-cell";

// The owner panel (Kestrel admins only): the business at a glance, everyone using Kestrel, access codes and messages.
// Only people who said yes to news and offers may get marketing emails (UK/EU law), so exports mark that clearly.
type State = "trial" | "ended" | "paid" | "free";
type Person = {
  email: string; name: string | null; job: string | null; role: string; team: string; team_id?: string; state: State; plan: string;
  trial_ends_at: string; paid_until: string | null; billing_status: string | null; access_until: string | null;
  joined_at: string; last_seen: string | null; leads: number; last_lead: string | null; country: string | null;
  size: string | null; website: string | null; heard_from: string | null; news_ok: boolean;
};
type Message = { name: string; email: string; company: string | null; topic: string; message: string; at: string };
type Totals = Record<"people" | "teams" | "trial" | "ended" | "paid" | "free" | "starter" | "pro" | "agency" | "mrr" | "new7" | "new30" | "leads" | "news_ok" | "extensions" | "messages", number>;
type Data = { totals: Totals; people: Person[]; messages: Message[] };

// Owner U4 (Affan, 3 Dec): a grouped menu on the left, like Settings (the old tab bar scrolled sideways).
const GROUPS = [
  ["Business", [["overview", "Overview"], ["health", "Funnel & Health"], ["people", "People"], ["usage", "Usage"], ["messages", "Messages"]]],
  ["Growth", [["access", "Access codes"], ["creators", "Creators"], ["offers", "Offers"]]],
  ["Platform", [["ai", "AI"], ["assistant", "Assistant"], ["verifier", "Email verifier"], ["google", "Google sign-in"], ["keys", "Keys"]]],
  ["Security", [["security", "Two-step sign-in"], ["audit", "Audit log"]]],
] as const;
type Tab = (typeof GROUPS)[number][1][number][0];
const STATE_TONE: Record<State, string> = { trial: "blue", ended: "orange", paid: "green", free: "purple" };
const STATE_NAMES: Record<State, string> = { trial: "On trial", ended: "Trial ended", paid: "Paying", free: "Free access" };
// Short date for tables: "23 Nov", with the year only when it is not this year.
const short = (s: string | null) => {
  if (!s) return "—";
  const d = new Date(s);
  return d.toLocaleDateString(undefined, d.getFullYear() === new Date().getFullYear() ? { day: "numeric", month: "short" } : { day: "numeric", month: "short", year: "numeric" });
};
const day = (s: string | null) => (s ? new Date(s).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "—");

const DEMO_OWNER_DATA: Data = {
  totals: {
    people: 38,
    teams: 14,
    trial: 12,
    ended: 8,
    paid: 14,
    free: 4,
    starter: 5,
    pro: 7,
    agency: 2,
    mrr: 2840,
    new7: 9,
    new30: 24,
    leads: 18450,
    news_ok: 29,
    extensions: 6,
    messages: 3,
  },
  people: [
    { email: "david.kim@summit-agency.test", name: "David Kim", job: "Founder & Lead Strategist", role: "owner", team: "Summit Media Group", state: "paid", plan: "pro", trial_ends_at: "2026-11-20T00:00:00.000Z", paid_until: "2027-11-20T00:00:00.000Z", billing_status: "active", access_until: null, joined_at: "2026-10-15T09:30:00.000Z", last_seen: "2026-11-23T08:15:00.000Z", leads: 420, last_lead: "2026-11-23T08:10:00.000Z", country: "United States", size: "6–10", website: "summit-agency.test", heard_from: "Twitter / X recommendation", news_ok: true },
    { email: "claire.dupont@atelier-motion.test", name: "Claire Dupont", job: "Creative Director", role: "owner", team: "Atelier Motion Studio", state: "free", plan: "agency", trial_ends_at: "2026-11-10T00:00:00.000Z", paid_until: null, billing_status: null, access_until: "2027-02-10T00:00:00.000Z", joined_at: "2026-11-02T11:20:00.000Z", last_seen: "2026-11-23T07:45:00.000Z", leads: 890, last_lead: "2026-11-23T07:40:00.000Z", country: "France", size: "2–5", website: "atelier-motion.test", heard_from: "Affan YouTube breakdown", news_ok: true }
  ],
  messages: []
};

export default function OwnerView({ toast, demo, mfaGate = null }: { toast: (t: string) => void; demo?: boolean; mfaGate?: AdminMfaGateState | null }) {
  const [tab, setTab] = useState<Tab>("overview");
  const [clientGate, setClientGate] = useState<AdminMfaGateState | null>(mfaGate);
  const effectiveGate = clientGate ?? mfaGate;
  const [data, setData] = useState<Data | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [msg] = useState("");
  const [q, setQ] = useState("");
  const [state, setState] = useState<"" | State>("");
  const [newsOnly, setNewsOnly] = useState(false);
  const [now] = useState(() => Date.now());
  const [allSlotsSet, setAllSlotsSet] = useState(false);
  const [planFor, setPlanFor] = useState<{ team: string; name: string; plan: PlanId; days: number } | null>(null);
  const [replyIdx, setReplyIdx] = useState<number | null>(null);
  const [replyText, setReplyText] = useState("");
  const [replyBusy, setReplyBusy] = useState(false);

  async function sendSupportReply(m: Message) {
    if (!replyText.trim()) return;
    setReplyBusy(true);
    try {
      const res = await fetch("/api/owner/reply", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ to: m.email, subject: `Re: ${m.topic} — Kestrel`, text: replyText.trim() }),
      });
      const out = await res.json().catch(() => null);
      if (!res.ok) {
        toast(out?.error || "Could not send reply.");
      } else {
        toast(`Reply sent to ${m.email}.`);
        setReplyIdx(null);
        setReplyText("");
      }
    } catch {
      toast("Could not reach reply endpoint.");
    } finally {
      setReplyBusy(false);
    }
  }
  // Owner → People → Change plan (database 049): free access of Starter, Pro or Agency for some days, or take it back.
  async function changePlan(clear = false) {
    if (!planFor) return;
    const { error } = clear ? await supabaseBrowser().rpc("admin_clear_team_plan", { t: planFor.team })
      : await supabaseBrowser().rpc("admin_set_team_plan", { t: planFor.team, p: planFor.plan, days: planFor.days });
    if (error) { toast(/admin_set_team_plan|admin_clear_team_plan|schema cache/i.test(error.message) ? "Changing plans needs database 049." : error.message); return; }
    toast(clear ? `${planFor.name}: free access taken back.` : `${planFor.name}: ${planName(planFor.plan)} for ${planFor.days} days.`);
    setPlanFor(null); load();
  }

  const load = useCallback(async () => {
    if (demo) {
      setData(DEMO_OWNER_DATA);
      setLoading(false);
      setErrorMsg(null);
      return;
    }
    if (mfaGate && mfaGate.status !== "allow") {
      setClientGate(mfaGate);
      setLoading(false);
      return;
    }
    setLoading(true);
    setErrorMsg(null);
    try {
      const sb = supabaseBrowser();
      const { data: reqData, error: reqErr } = await sb.rpc("admin_mfa_required");
      if (!reqErr && reqData === true) {
        const [aalRes, facRes] = await Promise.all([
          sb.auth.mfa.getAuthenticatorAssuranceLevel(),
          sb.auth.mfa.listFactors(),
        ]);
        const verified = (facRes.data?.totp ?? []).filter((f) => f.status === "verified");
        const gate = decideAdminMfaGate({
          requireMfa: true,
          currentLevel: aalRes.data?.currentLevel ?? null,
          hasVerifiedFactor: verified.length > 0,
        });
        if (gate.status !== "allow") {
          setClientGate(gate);
          setLoading(false);
          return;
        }
      }
      setClientGate(null);
      const { data: d, error } = await sb.rpc("admin_overview");
      if (error) {
        setErrorMsg(error.message || "You don't have access.");
        setData(null);
        setLoading(false);
        return;
      }
      if (!d) {
        setErrorMsg("You don't have access.");
        setData(null);
        setLoading(false);
        return;
      }
      setData(d as Data);
      setLoading(false);
      // Check if all 3 AI slots are set to hide legacy Assistant tab
      try {
        const { data: slotRows } = await supabaseBrowser().from("ai_slots").select("slot,model,secret_id,enabled");
        if (Array.isArray(slotRows)) {
          const readyCount = slotRows.filter(
            (r: { slot: string; model?: string; secret_id?: string | null; enabled?: boolean }) =>
              r.enabled !== false && Boolean(r.secret_id) && Boolean(r.model?.trim())
          ).length;
          setAllSlotsSet(readyCount >= 3);
        }
      } catch {
        // 077 not applied yet
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "You don't have access.";
      setErrorMsg(msg);
      setData(null);
      setLoading(false);
    }
  }, [demo, mfaGate]);
  useEffect(() => { Promise.resolve().then(load); }, [load]);

  const people = useMemo(() => (data?.people ?? []).filter((p) =>
    (!state || p.state === state) && (!newsOnly || p.news_ok) &&
    (!q || [p.email, p.name, p.team, p.country, p.job].some((v) => String(v ?? "").toLowerCase().includes(q.toLowerCase())))), [data, state, newsOnly, q]);

  function exportCsv() {
    const head = ["Email", "Name", "Job title", "Role", "Team", "Status", "Plan", "Trial ends", "Paid until", "Free access until", "Joined", "Last sign-in", "Leads", "Country", "Team size", "Website", "Found us", "News and offers"];
    const rows = people.map((p) => [p.email, p.name, p.job, p.role, p.team, STATE_NAMES[p.state], p.state === "paid" ? planName(p.plan as PlanId) : "", day(p.trial_ends_at), p.paid_until ? day(p.paid_until) : "",
      p.access_until ? day(p.access_until) : "", day(p.joined_at), p.last_seen ? day(p.last_seen) : "", p.leads, p.country, p.size, p.website, p.heard_from, p.news_ok ? "yes" : "no"]);
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([[head, ...rows].map((r) => r.map(csvCell).join(",")).join("\n")], { type: "text/csv" }));
    a.download = `kestrel-people-${new Date().toISOString().slice(0, 10)}.csv`; a.click();
    toast(`Exported ${people.length} people.`);
  }
  async function copyEmails() {
    const list = [...new Set(people.filter((p) => p.news_ok).map((p) => p.email))];
    await navigator.clipboard.writeText(list.join(", "));
    toast(`Copied ${list.length} emails of people who said yes to offers.`);
  }

  const t = data?.totals;
  const stats: [string, string | number, string][] = t ? [
    ["Monthly revenue", `$${t.mrr.toLocaleString()}`, "Paying teams at full price"],
    ["Paying teams", t.paid, `${t.starter} Starter · ${t.pro} Pro · ${t.agency} Agency`],
    ["On free trial", t.trial, "Trial still running"],
    ["Trial ended", t.ended, "Not paying yet"],
    ["Free access", t.free, "Using an access code"],
    ["People", t.people, `${t.teams} teams · ${t.new7} new this week`],
    ["Said yes to offers", t.news_ok, "May get news and discounts"],
    ["Leads collected", t.leads.toLocaleString(), `${t.extensions} extensions active this week`],
  ] : [];
  const groups = GROUPS.map(([g, items]) => [g, items.filter(([id]) => !(allSlotsSet && id === "assistant"))] as const);
  const stateLine = (p: Person) => p.state === "paid" ? `${planName(p.plan as PlanId)} · until ${short(p.paid_until)}` : p.state === "free" ? `until ${short(p.access_until)}` : p.state === "trial" ? `${Math.max(0, Math.ceil((Date.parse(p.trial_ends_at) - now) / 864e5))} days left` : `ended ${short(p.trial_ends_at)}`;

  // Change plan opens as a centred pop-up; Escape closes it.
  useEffect(() => {
    if (!planFor) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setPlanFor(null); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [planFor]);

  if (!demo && effectiveGate && effectiveGate.status !== "allow") {
    return (
      <AdminMfaGate
        mode={effectiveGate.status}
        toast={toast}
        onVerified={() => window.location.reload()}
      />
    );
  }

  const ready = !errorMsg && Boolean(data || demo);
  return (
    <div className="ow-page">
      <header className="ow-head">
        <h1>Owner <Tip text="Only you (Kestrel admins) can see this page: the business at a glance, everyone using Kestrel, access codes and contact messages." /></h1>
        <p>{t ? `${t.people} people · ${t.paid} paying · $${t.mrr.toLocaleString()} a month` : errorMsg ? "No access" : "Loading…"}</p>
      </header>

      {errorMsg ? (
        <div className="ow-panel ow-denied" role="alert">
          <b>Access denied</b>
          <p>{errorMsg}</p>
          <p>Only platform administrators can see the Owner page.</p>
        </div>
      ) : null}

      {ready ? (
        <div className="ow-body">
          <nav className="ow-nav" aria-label="Owner sections">
            {groups.map(([g, items]) => (
              <div className="ow-group" key={g}>
                <small>{g}</small>
                {items.map(([id, label]) => (
                  <button key={id} type="button" data-tab={id} className={`ow-navi${tab === id ? " on" : ""}`} aria-current={tab === id ? "page" : undefined} onClick={() => setTab(id)}>
                    <span>{label}</span>{id === "messages" && t?.messages ? <em>{t.messages}</em> : null}
                  </button>
                ))}
              </div>
            ))}
          </nav>
          <label className="ow-navsel">
            <span className="sr-only">Owner section</span>
            <select value={tab} onChange={(e) => setTab(e.target.value as Tab)}>
              {groups.map(([g, items]) => <optgroup key={g} label={g}>{items.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</optgroup>)}
            </select>
            <ChevronDown size={16} className="ow-caret" aria-hidden="true" />
          </label>

          <main className="ow-main">
            {tab === "access" ? <AccessView toast={toast} embedded /> : null}
            {tab === "ai" ? <OwnerAi toast={toast} demo={demo} onSlotsStatus={setAllSlotsSet} /> : null}
            {tab === "assistant" ? <OwnerAssistant toast={toast} demo={demo} /> : null}
            {tab === "google" ? <OwnerGoogle toast={toast} /> : null}
            {tab === "creators" ? <CreatorsView toast={toast} /> : null}
            {tab === "verifier" ? <OwnerVerifier toast={toast} /> : null}
            {tab === "offers" ? <OwnerOffers toast={toast} /> : null}
            {tab === "usage" ? <OwnerUsage toast={toast} /> : null}
            {tab === "health" ? <OwnerHealth demo={demo} /> : null}
            {tab === "audit" ? <OwnerAudit demo={demo} /> : null}
            {tab === "security" ? <OwnerSecurity demo={demo} toast={toast} /> : null}
            {tab === "keys" ? <OwnerKeys toast={toast} demo={demo} onOpenTab={(t: OwnerTabTarget) => setTab(t)} /> : null}

            {tab === "overview" && loading ? <p className="ow-muted">Loading platform numbers…</p> : null}

            {tab === "overview" && t ? (
              <>
                <div className="ow-stats ow-4">{stats.map(([label, value, note]) => (
                  <div className="ow-stat" key={label}><small>{label}</small><b>{value}</b><span>{note}</span></div>
                ))}</div>
                <section className="ow-panel">
                  <div className="ow-ph"><h2>Newest people</h2><button type="button" className="ow-link" onClick={() => setTab("people")}>See all</button></div>
                  {(data?.people ?? []).length ? (
                    <ul className="ow-list">{(data?.people ?? []).slice(0, 8).map((p) => (
                      <li key={p.email + p.team}>
                        <div className="ow-it"><b>{p.email}</b><small>{p.team}</small></div>
                        <span className={`ow-tag t-${STATE_TONE[p.state]}`}><i />{STATE_NAMES[p.state]}</span>
                        <span className="ow-date">{short(p.joined_at)}</span>
                      </li>
                    ))}</ul>
                  ) : <p className="ow-muted">No one has signed up yet.</p>}
                </section>
              </>
            ) : null}

            {tab === "people" && data ? (
              <>
                <div className="ow-bar">
                  <label className="ow-search"><Search size={16} aria-hidden="true" /><input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search email, name, team, country" aria-label="Search people" /></label>
                  <div className="ow-tabs" role="group" aria-label="Filter by status">{([["", "All"], ["paid", "Paying"], ["trial", "Trial"], ["ended", "Ended"], ["free", "Free"]] as const).map(([v, l]) => <button key={v} type="button" className={`ow-tab${state === v ? " on" : ""}`} aria-pressed={state === v} onClick={() => setState(v)}>{l}</button>)}</div>
                  <label className="ow-check"><input type="checkbox" checked={newsOnly} onChange={(e) => setNewsOnly(e.target.checked)} /> Said yes to offers</label>
                  <span className="ow-grow" />
                  <button className="ow-btn" type="button" onClick={exportCsv}><Download size={15} aria-hidden="true" />Export CSV ({people.length})</button>
                  <button className="ow-btn primary" type="button" onClick={copyEmails}><Copy size={15} aria-hidden="true" />Copy emails for an offer</button>
                </div>
                <p className="ow-note">To send a special discount: copy the emails (only people who said yes to offers are copied), make a code in Lemon Squeezy → Discounts, and send it from your email tool. Always include a way to unsubscribe.</p>
                <section className="ow-panel ow-flush">
                  {people.length ? (
                    <div className="ow-scroll">
                      <table className="ow-table">
                        <thead><tr><th>Person</th><th>Team</th><th>Status</th><th className="num">Leads</th><th>Joined</th><th>Offers</th></tr></thead>
                        <tbody>{people.map((p) => (
                          <tr key={p.email + p.team}>
                            <td><b>{p.email}</b><small>{[p.name, p.job, p.country].filter(Boolean).join(" · ")}</small></td>
                            <td className="wrap">{p.team}<small>{p.role}{p.size ? ` · ${p.size} people` : ""}</small>{p.team_id && p.role === "owner" ? <button type="button" className="ow-link ow-sm" onClick={() => setPlanFor({ team: p.team_id!, name: p.team, plan: (["starter", "pro", "agency"].includes(p.plan) ? p.plan : "pro") as PlanId, days: 30 })}>Change plan</button> : null}</td>
                            <td><span className={`ow-tag t-${STATE_TONE[p.state]}`}><i />{STATE_NAMES[p.state]}</span><small>{stateLine(p)}</small></td>
                            <td className="num">{p.leads.toLocaleString()}</td><td>{short(p.joined_at)}<small>{p.last_seen ? `Last seen ${short(p.last_seen)}` : "Never signed in"}</small></td><td>{p.news_ok ? "Yes" : "No"}</td>
                            
                          </tr>
                        ))}</tbody>
                      </table>
                    </div>
                  ) : <p className="ow-muted ow-pad">No people match this filter.</p>}
                </section>
                {planFor ? (
                  <div className="ow-overlay" onClick={(e) => { if (e.target === e.currentTarget) setPlanFor(null); }}>
                    <section className="ow-modal" role="dialog" aria-modal="true" aria-label={`Change plan: ${planFor.name}`}>
                      <div className="ow-ph"><h2>Change plan <Tip text="Gives this team the plan as free access for the days you choose (like an access code, without a code). It replaces their current free access. A paying team's Lemon Squeezy subscription is not changed: that stays in Lemon Squeezy." /></h2>
                        <button type="button" className="ow-ib" aria-label="Close" onClick={() => setPlanFor(null)}><X size={16} aria-hidden="true" /></button></div>
                      <p className="ow-note">{planFor.name}</p>
                      <div className="ow-fields">
                        <label className="ow-field"><span>Plan</span><span className="ow-select"><select value={planFor.plan} onChange={(e) => setPlanFor({ ...planFor, plan: e.target.value as PlanId })}>
                          <option value="starter">Starter</option><option value="pro">Pro</option><option value="agency">Agency</option></select><ChevronDown size={16} className="ow-caret" aria-hidden="true" /></span></label>
                        <label className="ow-field"><span>For how long</span><span className="ow-select"><select value={planFor.days} onChange={(e) => setPlanFor({ ...planFor, days: Number(e.target.value) })}>
                          {[7, 14, 30, 90, 180, 365, 730].map((d) => <option key={d} value={d}>{d < 365 ? `${d} days` : `${d / 365} year${d > 365 ? "s" : ""}`}</option>)}</select><ChevronDown size={16} className="ow-caret" aria-hidden="true" /></span></label>
                      </div>
                      <div className="ow-actions">
                        <button type="button" className="ow-link bad" onClick={() => changePlan(true)}>Take back free access</button>
                        <span className="ow-grow" />
                        <button type="button" className="ow-btn" onClick={() => setPlanFor(null)}>Cancel</button>
                        <button type="button" className="ow-btn primary" onClick={() => changePlan()}>Save</button>
                      </div>
                    </section>
                  </div>
                ) : null}
              </>
            ) : null}

            {tab === "messages" && data ? (
              data.messages.length ? (
                <section className="ow-panel">
                  <ul className="ow-msgs">{data.messages.map((m, i) => (
                    <li key={i}>
                      <div className="ow-msg-top"><b>{m.name}{m.company ? ` · ${m.company}` : ""}</b><small>{m.topic} · {new Date(m.at).toLocaleString()}</small></div>
                      <p className="ow-msg">{m.message}</p>
                      <div className="ow-actions">
                        <button type="button" className="ow-btn sm primary" onClick={() => { setReplyIdx(replyIdx === i ? null : i); setReplyText(""); }}>Reply in app</button>
                        <a className="ow-btn sm" href={`mailto:${m.email}?subject=${encodeURIComponent("Re: your message to Kestrel")}`}>Mail app ({m.email})</a>
                      </div>
                      {replyIdx === i ? (
                        <div className="ow-reply">
                          <textarea className="ow-textarea" rows={4} value={replyText} onChange={(e) => setReplyText(e.target.value)} placeholder={`Write a reply to ${m.email}…`} aria-label={`Reply to ${m.email}`} />
                          <div className="ow-actions">
                            <button type="button" className="ow-btn sm primary" disabled={replyBusy || !replyText.trim()} onClick={() => void sendSupportReply(m)}>{replyBusy ? "Sending…" : "Send reply"}</button>
                            <button type="button" className="ow-btn sm" onClick={() => { setReplyIdx(null); setReplyText(""); }}>Cancel</button>
                          </div>
                        </div>
                      ) : null}
                    </li>
                  ))}</ul>
                </section>
              ) : <p className="ow-muted">No contact messages yet.</p>
            ) : null}

            {msg ? <p className="ow-muted" role="alert">{msg}</p> : null}
          </main>
        </div>
      ) : null}
      {!ready && loading && !errorMsg ? <p className="ow-muted">Loading platform numbers…</p> : null}
    </div>
  );
}
