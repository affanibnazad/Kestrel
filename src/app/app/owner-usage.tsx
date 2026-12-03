"use client";

import { askConfirm } from "@/components/dialog";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ChevronDown, Search } from "lucide-react";
import { Tip } from "@/components/ui";
import { OwModal } from "./owner-ui";
import { supabaseBrowser } from "@/lib/supabase/client";

// Owner → Usage (Kestrel admins, database 050). How every company uses Kestrel and who breaks the rules:
// searches, leads, sending (bounces, unsubscribes, spam complaints, emails to Do-not-contact), AI use, and flags.
// Open a team to see its searches (keyword and place), leads by day and source, sending by day, email accounts,
// members and lock history. Lock makes the team read-only (no sending, no AI, no extension) and shows them the reason.
// Never shows email text, passwords or keys. Owner U4 (Affan, 3 Dec): flat table; a team opens in a centred pop-up.
type Flag = { level: "red" | "amber"; text: string };
type Team = {
  id: string; name: string; owner: string | null; state: string; plan: string; locked_at: string | null; locked_reason: string | null; created_at: string;
  people: number; seen: string | null; searches: number; leads_new: number; leads_total: number; leads_top_day: number; sent: number; bounced: number;
  unsubs: number; paused: number; replies: number; complaints: number; dnc_sent: number; ai_messages: number; mailboxes: number; last_active: string | null; flags: Flag[];
};
type Detail = {
  searches: { key: string; status: string; found: number | null; saved: number | null; at: string; who: string | null }[];
  leads_by_day: { day: string; n: number }[]; leads_by_source: { source: string; n: number }[];
  mail_by_day: { day: string; sent: number; bounced: number; unsubs: number }[];
  mailboxes: { email: string; status: string; note: string | null }[];
  members: { email: string; role: string; joined_at: string; seen: string | null }[];
  actions: { action: string; reason: string | null; at: string; by: string | null }[];
};
const MODES: Record<string, string> = { maps: "Google Maps", search: "Google Search", osm: "OpenStreetMap", companies: "Companies House", youtube: "YouTube" };
const day = (s: string | null) => (s ? new Date(s).toLocaleDateString(undefined, { day: "numeric", month: "short" }) : "—");
const pct = (a: number, b: number) => (b ? `${Math.round((a * 1000) / b) / 10}%` : "—");
const NEEDS = /admin_usage|admin_team_usage|admin_lock_team|schema cache/i;


export default function OwnerUsage({ toast }: { toast: (t: string) => void }) {
  const [days, setDays] = useState(30);
  const [rows, setRows] = useState<Team[] | null>(null);
  const [err, setErr] = useState("");
  const [q, setQ] = useState("");
  const [only, setOnly] = useState<"all" | "flagged" | "locked">("all");
  const [open, setOpen] = useState<Team | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [reason, setReason] = useState("");

  const load = useCallback(async () => {
    try {
      const { data, error } = await supabaseBrowser().rpc("admin_usage", { days });
      if (error) {
        setErr(error.message || "You don't have access.");
        setRows([]);
        return;
      }
      setErr(""); setRows((data as Team[] | null) ?? []);
    } catch (err: unknown) {
      setErr(err instanceof Error ? err.message : "You don't have access.");
      setRows([]);
    }
  }, [days]);
  useEffect(() => { Promise.resolve().then(load); }, [load]);

  async function openTeam(t: Team) {
    setOpen(t); setDetail(null); setReason("");
    const { data, error } = await supabaseBrowser().rpc("admin_team_usage", { t: t.id, days });
    if (error) { toast(error.message); return; }
    setDetail(data as Detail);
  }
  async function lock(t: Team) {
    if (!await askConfirm(`Lock ${t.name}? The team becomes read-only at once: no sending, no AI, no extension. They see your reason.`)) return;
    const { error } = await supabaseBrowser().rpc("admin_lock_team", { t: t.id, reason });
    if (error) { toast(NEEDS.test(error.message) ? "Locking needs database 050." : error.message); return; }
    toast(`${t.name} is locked.`); setOpen(null); load();
  }
  async function unlock(t: Team) {
    const { error } = await supabaseBrowser().rpc("admin_unlock_team", { t: t.id });
    if (error) { toast(error.message); return; }
    toast(`${t.name} is unlocked.`); setOpen(null); load();
  }

  const list = useMemo(() => (rows ?? []).filter((r) =>
    (only === "all" || (only === "flagged" ? r.flags.length > 0 : Boolean(r.locked_at)))
    && (!q || `${r.name} ${r.owner ?? ""}`.toLowerCase().includes(q.trim().toLowerCase()))), [rows, only, q]);
  const flagged = (rows ?? []).filter((r) => r.flags.length).length;
  const red = (rows ?? []).filter((r) => r.flags.some((f) => f.level === "red")).length;

  if (err) return <p className="ow-note bad" role="alert">{err}</p>;
  const flagTags = (flags: Flag[]) => flags.map((f) => <span key={f.text} className={`ow-tag t-${f.level === "red" ? "red" : "orange"}`}><i />{f.text}</span>);
  const days2 = detail ? [...new Set([...detail.leads_by_day.map((d) => d.day), ...detail.mail_by_day.map((d) => d.day)])].sort().reverse() : [];
  return (
    <>
      <div className="ow-stats ow-4">
        <div className="ow-stat"><small>Teams</small><b>{(rows?.length ?? 0).toLocaleString()}</b><span>Using Kestrel</span></div>
        <div className="ow-stat"><small>With a flag</small><b>{flagged}</b><span>{red} red</span></div>
        <div className="ow-stat"><small>Locked</small><b>{(rows ?? []).filter((r) => r.locked_at).length}</b><span>Read-only now</span></div>
        <div className="ow-stat"><small>Emails sent</small><b>{(rows ?? []).reduce((n, r) => n + r.sent, 0).toLocaleString()}</b><span>Last {days} days</span></div>
      </div>
      <div className="ow-bar">
        <label className="ow-search"><Search size={16} aria-hidden="true" /><input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search team or owner email" aria-label="Search teams" /></label>
        <div className="ow-tabs" role="group" aria-label="Show">{([["all", "All"], ["flagged", "Flagged"], ["locked", "Locked"]] as const).map(([id, l]) =>
          <button key={id} type="button" className={`ow-tab${only === id ? " on" : ""}`} aria-pressed={only === id} onClick={() => setOnly(id)}>{l}</button>)}</div>
        <span className="ow-select ow-days"><select value={days} aria-label="Period" onChange={(e) => setDays(Number(e.target.value))}>
          {[7, 30, 90].map((d) => <option key={d} value={d}>Last {d} days</option>)}</select><ChevronDown size={16} className="ow-caret" aria-hidden="true" /></span>
        <Tip text="Red: spam complaints, emails to Do-not-contact, or bounces over 5% (20+ emails). Amber: unsubscribes over 5% (40+ emails), Kestrel paused their sending, over 5,000 leads in one day, or over 20 email accounts. Only numbers and search keywords are shown, never email text." />
      </div>
      <section className="ow-panel ow-flush">
        {!rows ? <p className="ow-muted ow-pad">Loading…</p> : !list.length ? <p className="ow-muted ow-pad">{rows.length ? "No teams match." : "No teams yet."}</p> : (
          <div className="ow-scroll">
            <table className="ow-table">
              <thead><tr><th>Team</th><th>Flags</th><th className="num">Searches</th><th className="num">New leads</th><th className="num">Sent</th><th className="num">AI</th><th>Last active</th></tr></thead>
              <tbody>{list.map((r) => (
                <tr key={r.id}>
                  <td className="wrap"><button type="button" className="ow-link ow-strong" onClick={() => openTeam(r)}>{r.name}</button>
                    <small>{r.owner ?? "—"} · {r.people} {r.people === 1 ? "person" : "people"}</small>
                    {r.locked_at ? <small><span className="ow-tag t-red"><i />Locked</span></small> : null}</td>
                  <td className="wrap">{r.flags.length ? <span className="ow-flags">{flagTags(r.flags)}</span> : <span className="ow-muted">—</span>}</td>
                  <td className="num">{r.searches.toLocaleString()}</td>
                  <td className="num">{r.leads_new.toLocaleString()}</td>
                  <td className="num">{r.sent.toLocaleString()}{r.sent ? <small>{pct(r.bounced, r.sent)} bounced · {pct(r.unsubs, r.sent)} unsub</small> : null}</td>
                  <td className="num">{r.ai_messages.toLocaleString()}</td>
                  <td>{day(r.last_active)}</td>
                </tr>))}</tbody>
            </table>
          </div>
        )}
      </section>

      {open ? (
        <OwModal xl label={`Usage: ${open.name}`} title={open.name} sub={`${open.owner ?? "—"} · ${open.state}${open.locked_at ? ` · locked ${day(open.locked_at)}` : ""}`} onClose={() => setOpen(null)}>
          {open.flags.length ? <span className="ow-flags">{flagTags(open.flags)}</span> : null}
          <div className="ow-stats ow-4">
            <div className="ow-stat"><small>Searches</small><b>{open.searches}</b><span>Last {days} days</span></div>
            <div className="ow-stat"><small>New leads</small><b>{open.leads_new.toLocaleString()}</b><span>{open.leads_total.toLocaleString()} in all</span></div>
            <div className="ow-stat"><small>Sent</small><b>{open.sent.toLocaleString()}</b><span>{open.replies} replies</span></div>
            <div className="ow-stat"><small>Complaints</small><b>{open.complaints}</b><span>{open.dnc_sent} to Do-not-contact</span></div>
          </div>
          {!detail ? <p className="ow-muted">Loading…</p> : (
            <div className="ow-ugrid">
              <section className="ow-sec ow-span">
                <h2>Searches <Tip text="Keyword and place each search used (from the extension's shared search progress), newest first, up to 300." /></h2>
                {detail.searches.length ? <div className="ow-panel ow-flush"><div className="ow-scroll ow-tall"><table className="ow-table"><tbody>{detail.searches.map((s) => {
                    const [mode, site, keyword, place] = s.key.split("|");
                    return <tr key={s.key}><td className="wrap"><b>{keyword}{place ? ` · ${place}` : ""}</b><small>{MODES[mode] ?? mode}{site ? ` · ${site}` : ""}{s.who ? ` · ${s.who}` : ""}</small></td><td className="num">{s.saved ?? 0} saved</td><td className="end">{day(s.at)}</td></tr>;
                  })}</tbody></table></div></div> : <p className="ow-muted">No searches in this period.</p>}
              </section>
              <section className="ow-sec">
                <h2>Leads and emails by day</h2>
                {days2.length ? <div className="ow-panel ow-flush"><div className="ow-scroll ow-tall"><table className="ow-table"><thead><tr><th>Day</th><th className="num">Leads</th><th className="num">Sent</th><th className="num">Bounced</th><th className="num">Unsubs</th></tr></thead><tbody>
                    {days2.map((d) => {
                      const l = detail.leads_by_day.find((x) => x.day === d); const m = detail.mail_by_day.find((x) => x.day === d);
                      return <tr key={d}><td>{day(d)}</td><td className="num">{l?.n ?? 0}</td><td className="num">{m?.sent ?? 0}</td><td className="num">{m?.bounced ?? 0}</td><td className="num">{m?.unsubs ?? 0}</td></tr>;
                    })}</tbody></table></div></div> : <p className="ow-muted">Nothing in this period.</p>}
              </section>
              <section className="ow-sec">
                <h2>Leads by source</h2>
                {detail.leads_by_source.length ? <div className="ow-panel ow-flush"><table className="ow-table"><tbody>{detail.leads_by_source.map((s) => <tr key={s.source}><td className="cap">{s.source}</td><td className="num">{s.n.toLocaleString()}</td></tr>)}</tbody></table></div> : <p className="ow-muted">No leads yet.</p>}
              </section>
              <section className="ow-sec">
                <h2>Email accounts</h2>
                {detail.mailboxes.length ? <div className="ow-panel ow-flush"><table className="ow-table"><tbody>{detail.mailboxes.map((m) => <tr key={m.email}><td className="wrap">{m.email}{m.note ? <small>{m.note}</small> : null}</td><td className="end cap">{m.status}</td></tr>)}</tbody></table></div> : <p className="ow-muted">None.</p>}
              </section>
              <section className="ow-sec">
                <h2>People</h2>
                <div className="ow-panel ow-flush">
                  <table className="ow-table"><tbody>{detail.members.map((m) => <tr key={m.email}><td className="wrap">{m.email}<small className="cap">{m.role}</small></td><td className="end">Seen {day(m.seen)}</td></tr>)}</tbody></table>
                </div>
              </section>
              {detail.actions.length ? (
                <section className="ow-sec ow-span">
                  <h2>Lock history</h2>
                  <div className="ow-panel ow-flush">
                    <table className="ow-table"><tbody>{detail.actions.map((a) => <tr key={a.at}><td className="cap">{a.action}</td><td className="wrap">{a.reason ?? ""}</td><td className="end">{day(a.at)}{a.by ? ` · ${a.by}` : ""}</td></tr>)}</tbody></table>
                  </div>
                </section>
              ) : null}
            </div>
          )}
          {open.locked_at ? (
            <div className="ow-actions">
              <p className="ow-note">Reason they see: {open.locked_reason}</p>
              <span className="ow-grow" />
              <button type="button" className="ow-btn primary" onClick={() => unlock(open)}>Unlock</button>
            </div>
          ) : (
            <div className="ow-inline">
              <label className="ow-field ow-fill"><span>Reason (the team sees it)</span><input className="ow-input" value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} placeholder="Spam complaints about your emails." /></label>
              <button type="button" className="ow-btn bad" disabled={reason.trim().length < 3} onClick={() => lock(open)}>Lock team</button>
            </div>
          )}
        </OwModal>
      ) : null}
    </>
  );
}
