"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { Ban, ChevronRight, CircleCheck, LayoutGrid, List, Mail, Pause, PenLine, Plus, RefreshCw, Search, Send } from "lucide-react";
import { Tip } from "@/components/ui";
import type { LeadRow } from "@/lib/leads";
import { MAILBOX_COLUMNS, type Mailbox } from "@/lib/mail";
import { CAMPAIGN_COLUMNS, CAMPAIGN_COLUMNS_M2, CAMPAIGN_COLUMNS_M3, STATUS_NAMES, STATUS_TONE, TIME_ZONES, rate, testOk, type BoxToday, type Campaign, type CampaignLeadStatus, type CampaignStatus } from "@/lib/campaign";
import { cleanSteps } from "@/lib/sequence";
import { setAskFocus } from "@/lib/ask-focus";
import CampaignDetail, { type Count, type Draft, type Seq } from "./campaign-detail";

// Mail → Campaigns, organised like the leading tools: a list with each campaign's progress and replies; click one for
// its tabs (Analytics · Leads · Sequences · Schedule · Options). The database's timer sends a few emails every minute
// inside the sending hours, at most each account's daily limit, follow-ups only to people who did not reply.
type Acct = { team_id: string; role: string } | null;
type Show = "all" | CampaignStatus;
const HELP = "A campaign sends each lead's written emails (first email, then follow-ups) from your email accounts. Kestrel sends a few each minute inside your sending hours, at most each account's daily limit (25 is safe), one email every 3 to 7 minutes per account. Follow-ups stop when someone replies. Do-not-contact leads are never emailed.";
const tally = (rows: { campaign_id: string; status: CampaignLeadStatus; first_sent_at: string | null }[]) => {
  const out: Record<string, Count> = {};
  for (const r of rows) {
    const k = (out[r.campaign_id] ??= {}); k[r.status] = (k[r.status] ?? 0) + 1; k.total = (k.total ?? 0) + 1;
    if (r.first_sent_at) k.started = (k.started ?? 0) + 1;
  }
  return out;
};

export default function CampaignsView({ account, leads, demo, editable, toast, blocked, go, me = "", lists = [], inList = {} }: {
  account: Acct; leads: LeadRow[]; demo: boolean; editable: boolean; toast: (t: string) => void; blocked: (l: LeadRow) => boolean; go: (view: string) => void;
  me?: string; lists?: { id: string; name: string }[]; inList?: Record<string, string[]>;
}) {
  const [list, setList] = useState<Campaign[]>([]);
  const [counts, setCounts] = useState<Record<string, Count>>({});
  // Which campaigns each lead is already in (a lead is added to campaign_leads only when its campaign starts).
  const [usedIn, setUsedIn] = useState<Map<string, string[]>>(new Map());
  const [sequences, setSequences] = useState<Seq[]>([]);
  const [boxes, setBoxes] = useState<Mailbox[]>([]);
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [tracking, setTracking] = useState(false);
  const [today, setToday] = useState<Record<string, BoxToday>>({});
  const [hunter, setHunter] = useState(false);
  const [now, setNow] = useState(0);   // set after the first render (no clock during prerender)
  useEffect(() => { Promise.resolve().then(() => setNow(Date.now())); }, []);
  const [missing, setMissing] = useState(false);
  // The open campaign is in the address (?view=campaigns&c=<id>), so it can be bookmarked and Back closes it.
  const [open, setOpenState] = useState<string | null>(null);
  const setOpen = useCallback((id: string | null) => {
    setOpenState(id);
    try { const u = new URL(location.href); if (id) u.searchParams.set("c", id); else u.searchParams.delete("c"); history.pushState(null, "", `${u.pathname}${u.search}`); } catch { /* fine */ }
  }, []);
  // Kestrel AI's panel on this page talks about the campaign that is open.
  useEffect(() => { setAskFocus({ campaign_id: open }); return () => setAskFocus({ campaign_id: null }); }, [open]);
  // Tell the sidebar which campaign was opened, so it can show it under "Recent".
  useEffect(() => {
    if (!open) return;
    const c = list.find((x) => x.id === open);
    if (c?.name) window.dispatchEvent(new CustomEvent("kestrel-open-campaign", { detail: { name: c.name, id: c.id } }));
  }, [open, list]);
  // The sidebar's "New campaign" button, and a "Recent" link that opens a campaign by id.
  const [naming, setNaming] = useState<string | null>(null);
  useEffect(() => {
    const onNew = () => setNaming("");
    const onId = (e: Event) => { const id = (e as CustomEvent).detail?.id as string | undefined; if (id) setOpen(id); };
    window.addEventListener("kestrel-new-campaign", onNew);
    window.addEventListener("kestrel-open-campaign-id", onId);
    return () => { window.removeEventListener("kestrel-new-campaign", onNew); window.removeEventListener("kestrel-open-campaign-id", onId); };
  }, [setOpen]);
  useEffect(() => {
    const read = () => { const c = new URLSearchParams(location.search).get("c"); setOpenState(c && /^([0-9a-f-]{36}|demo-[a-z])$/i.test(c) ? c : null); };
    read(); window.addEventListener("popstate", read);
    return () => window.removeEventListener("popstate", read);
  }, []);
  useEffect(() => {
    if (open && list.length > 0 && !list.some((c) => c.id === open)) {
      Promise.resolve().then(() => setOpenState(null));
      try {
        const u = new URL(location.href);
        if (u.searchParams.has("c")) {
          u.searchParams.delete("c");
          history.replaceState(null, "", `${u.pathname}${u.search}`);
        }
      } catch { /* fine */ }
    }
  }, [list, open]);
  const [q, setQ] = useState("");
  const [show, setShow] = useState<Show>("all");
  const [layout, setLayoutState] = useState<"grid" | "list">("grid");
  useEffect(() => { try { const v = localStorage.getItem("kestrel-camp-layout"); if (v === "list") Promise.resolve().then(() => setLayoutState("list")); } catch { /* fine */ } }, []);
  const setLayout = (v: "grid" | "list") => { setLayoutState(v); try { localStorage.setItem("kestrel-camp-layout", v); } catch { /* fine */ } };
  const sb = supabaseBrowser;

  const activeTeamRef = useRef(account?.team_id);
  const reqGenRef = useRef(0);
  useEffect(() => {
    if (account?.team_id !== activeTeamRef.current) {
      activeTeamRef.current = account?.team_id;
      reqGenRef.current += 1;
    }
  }, [account?.team_id]);

  // The campaign list with the M2 options (026); the older columns before 026 is run.
  const campaignsQuery = useCallback(async () => {
    // Newest columns first (051), then M2 (026), then the oldest set: the App works before each database step.
    for (const cols of [CAMPAIGN_COLUMNS_M3, CAMPAIGN_COLUMNS_M2]) {
      const r = await sb().from("campaigns").select(cols).order("created_at", { ascending: false });
      if (!r.error) return r;
    }
    return sb().from("campaigns").select(CAMPAIGN_COLUMNS).order("created_at", { ascending: false });
  }, [sb]);

  // Recently deleted campaigns, with who and when (database 054). Missing function = older database: just hidden.
  type Deleted = { campaign_id: string; name: string; status: string; leads: number; sent: number; deleted_at: string; deleted_by: string; can_restore: boolean };
  const [deleted, setDeleted] = useState<Deleted[] | null>(null);
  const loadDeleted = useCallback(async () => {
    if (demo || !account) return;
    const currentGen = reqGenRef.current;
    const currentTeam = account.team_id;
    const { data, error } = await sb().rpc("campaign_deletions_list");
    if (reqGenRef.current !== currentGen || activeTeamRef.current !== currentTeam) return;
    if (!error) setDeleted((data ?? []) as Deleted[]);
  }, [demo, account, sb]);
  const load = useCallback(async () => {
    if (demo || !account) {
      setSequences([{ id: "demo-seq", name: "Agencies (example)", weekdays_only: true }]);
      setBoxes([{ id: "demo-1", email: "alex@northlight-studio.test", status: "ok", imap_ok: true, daily_limit: 25 } as Mailbox]);
      const t = new Date().toISOString();
      setList([
        { id: "demo-c", team_id: "demo", name: "Video agencies, London (example)", sequence_id: "demo-seq", mailbox_ids: ["demo-1"], status: "running", time_zone: "Europe/London",
          window_start: 9, window_end: 17, weekdays_only: true, track_opens: true, verify_emails: true, lead_time_zone: true, stop_company: true, paused_reason: null, tested_at: t, started_at: t, created_at: t },
        { id: "demo-d", team_id: "demo", name: "Cafés, Manchester (example)", sequence_id: "demo-seq", mailbox_ids: ["demo-1"], status: "draft", time_zone: "Europe/London",
          window_start: 9, window_end: 17, weekdays_only: true, track_opens: false, verify_emails: true, lead_time_zone: true, stop_company: true, paused_reason: null, tested_at: null, started_at: null, created_at: t },
      ]);
      setCounts({ "demo-c": { total: 40, started: 30, active: 31, done: 4, replied: 3, unsubscribed: 1, bounced: 1 } });
      setDrafts(leads.filter((l) => l.email).map((l) => ({ id: l.id, email: l.email, name: l.name, outreach: { body: "Hey…", steps: [{ day: 0, subject: "quick question", body: `Hey ${l.name},\n\nSaw your work…\n\nNot relevant? Reply "no" and I won't write again.` }, { day: 5, subject: "", body: `Hey ${l.name},\n\nA quick follow-up…\n\nNot relevant? Reply "no" and I won't write again.` }] } })));
      return;
    }
    const currentGen = reqGenRef.current;
    const currentTeam = account.team_id;
    const isCurrent = () => reqGenRef.current === currentGen && activeTeamRef.current === currentTeam;

    const [c, s, b, t, k] = await Promise.all([
      campaignsQuery(),
      sb().from("sequences").select("id,name,weekdays_only,steps").order("name"),
      sb().from("mailboxes").select(`${MAILBOX_COLUMNS},ramp_up`).eq("team_id", account.team_id).order("created_at"),
      sb().rpc("mailbox_today"),
      sb().rpc("list_team_keys"),
    ]);
    if (!isCurrent()) return;
    if (c.error) { setMissing(true); return; }
    setList((c.data as unknown as Campaign[]) ?? []);
    setSequences(((s.data ?? []) as (Seq & { steps?: unknown })[]).map((x) => ({ ...x, steps: cleanSteps(x.steps) })));
    // ramp_up is read when the database has it (019); otherwise the plain columns.
    const boxRows = b.error ? (await sb().from("mailboxes").select(MAILBOX_COLUMNS).eq("team_id", account.team_id).order("created_at")).data : b.data;
    if (!isCurrent()) return;
    setBoxes((boxRows as Mailbox[] | null) ?? []);
    const ramp = new Map(((boxRows ?? []) as { id: string; ramp_up?: boolean }[]).map((x) => [x.id, x.ramp_up]));
    setToday(Object.fromEntries(((t.data ?? []) as { id: string; limit_today: number }[]).map((x) => [x.id, { daily_limit: 0, limit_today: x.limit_today, ramp_up: ramp.get(x.id) ?? true }])));
    setHunter(((k.data ?? []) as { service: string }[]).some((x) => x.service === "hunter"));
    const { data: rows } = await sb().from("campaign_leads").select("campaign_id,lead_id,status,first_sent_at").limit(20000);
    if (!isCurrent()) return;
    setCounts(tally((rows ?? []) as Parameters<typeof tally>[0]));
    const used = new Map<string, string[]>();
    for (const r of (rows ?? []) as { campaign_id: string; lead_id: string | null }[]) if (r.lead_id) used.set(r.lead_id, [...(used.get(r.lead_id) ?? []), r.campaign_id]);
    setUsedIn(used);
    const { data: tr } = await sb().rpc("my_tracking");
    if (!isCurrent()) return;
    setTracking(Boolean((tr as { ok?: boolean } | null)?.ok));
    // The written emails of every lead (only what a campaign needs).
    const got: Draft[] = [];
    for (let from = 0; from < 20000; from += 1000) {
      const { data } = await sb().from("leads").select("id,email,name,outreach:data->outreach").range(from, from + 999);
      if (!isCurrent()) return;
      got.push(...(((data ?? []) as Draft[]).map((d) => ({ ...d, sequence: (d.outreach as { sequence?: string } | null)?.sequence ?? null }))));
      if (!data || data.length < 1000) break;
    }
    if (!isCurrent()) return;
    setDrafts(got);
  }, [account, demo, leads, sb, campaignsQuery]);
  useEffect(() => { Promise.resolve().then(load); }, [load]);
  useEffect(() => { Promise.resolve().then(loadDeleted); }, [loadDeleted, list.length]);
  // Every 15 seconds while the page is visible: the campaign list and its numbers (not the drafts).
  const refresh = useCallback(async () => {
    if (demo || !account) return;
    const currentGen = reqGenRef.current;
    const currentTeam = account.team_id;
    const [{ data: cs }, { data: rows }] = await Promise.all([
      campaignsQuery(),
      sb().from("campaign_leads").select("campaign_id,status,first_sent_at").limit(20000),
    ]);
    if (reqGenRef.current !== currentGen || activeTeamRef.current !== currentTeam) return;
    if (cs) setList(cs as unknown as Campaign[]);
    setCounts(tally((rows ?? []) as Parameters<typeof tally>[0]));
  }, [account, demo, sb, campaignsQuery]);
  useEffect(() => {
    const t = setInterval(() => { if (document.visibilityState === "visible") refresh(); }, 15000);
    return () => clearInterval(t);
  }, [refresh]);

  const byId = useMemo(() => new Map(leads.map((l) => [l.id, l])), [leads]);
  const okBoxes = boxes.filter((b) => b.status === "ok" && b.imap_ok === true);

  // Like the leading tools: a new campaign starts with just a name, then opens on its Leads tab.
  async function create(e: React.FormEvent) {
    e.preventDefault();
    const name = (naming ?? "").trim().slice(0, 80);
    if (!name) { toast("Give the campaign a name."); return; }
    if (demo || !account) { toast("Making a campaign needs a signed-in team."); return; }
    const seq = sequences[0];
    // Defaults: this computer's time zone (when Kestrel knows it), and Verify on when the team has a Hunter key.
    let zone = "Europe/London";
    try { const z = Intl.DateTimeFormat().resolvedOptions().timeZone; if (TIME_ZONES.includes(z)) zone = z; } catch { /* keep London */ }
    const { data, error } = await sb().from("campaigns").insert({ team_id: account.team_id, name, sequence_id: seq?.id ?? null, mailbox_ids: okBoxes.map((b) => b.id),
      time_zone: zone, window_start: 9, window_end: 17, weekdays_only: seq?.weekdays_only ?? true, track_opens: false, verify_emails: hunter }).select("id").single();
    if (error) { toast(/duplicate|unique/.test(error.message) ? "A campaign with that name already exists." : error.message); return; }
    setNaming(null);
    await load();
    setOpen((data as { id: string }).id);
  }

  if (missing) return <div className="app-page"><p className="plan-msg">Campaigns are coming soon to your workspace. Please check back shortly.</p></div>;
  const current = list.find((c) => c.id === open);
  const boxLine = (c: Campaign) => { const mailboxIds = c.mailbox_ids ?? []; const em = boxes.filter((b) => mailboxIds.includes(b.id)).map((b) => b.email); return em.length ? `${em[0]}${em.length > 1 ? ` +${em.length - 1}` : ""}` : "no email account"; };
  const detail = current ? <CampaignDetail key={`${current.id}-${current.status}`} campaign={current} count={counts[current.id] ?? {}} sequences={sequences} boxes={boxes} today={today} drafts={drafts} usedIn={usedIn} byId={byId} blocked={blocked}
    tracking={tracking} demo={demo} editable={editable} tested={testOk(current, list, now)} me={me} lists={lists} inList={inList}
    toast={toast} go={go} onBack={() => setOpen(null)} onOpen={setOpen} reload={load} /> : null;
  // U3 (Affan, 3 Dec): flat and quiet, like Replies. The campaign list on the left, the campaign in the middle,
  // its status, email accounts and numbers on the right. No boxes inside boxes, no pill rows.
  const toneOf = (c: Campaign) => STATUS_TONE[c.status];
  const keyOpen = (id: string) => (e: React.KeyboardEvent) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setOpen(id); } };
  if (current) {
    const k = counts[current.id] ?? {}, seq = sequences.find((x) => x.id === current.sequence_id);
    const mine = boxes.filter((b) => (current.mailbox_ids ?? []).includes(b.id));
    const say: Record<CampaignStatus, string> = {
      running: "Emails are going out inside your sending hours.",
      paused: "Paused. Nothing is sent until you resume.",
      draft: "Not started yet. Ready leads are sent once you start.",
      stopped: "Stopped. Nothing more is sent.",
      done: "All emails and follow-ups are finished.",
    };
    const rail = list.filter((c) => !q || (c.name ?? "").toLowerCase().includes(q.trim().toLowerCase()));
    return (
      <div className="cp-detail">
        <aside className="cp-rail" aria-label="Campaigns list">
          <div className="cp-rhead">
            <div className="cp-rtitle"><span>Campaigns</span><small>{list.length}</small></div>
            <label className="cp-search"><Search size={16} strokeWidth={1.8} aria-hidden="true" />
              <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search campaigns" aria-label="Search campaigns" autoComplete="off" name="kestrel-search" data-1p-ignore data-lpignore="true" /></label>
          </div>
          <div className="cp-rlist">
            {rail.map((c) => (
              <div key={c.id} role="button" tabIndex={0} aria-current={c.id === current.id ? "true" : undefined}
                className={`cp-rrow t-${toneOf(c)}${c.id === current.id ? " on" : ""}`} onClick={() => setOpen(c.id)} onKeyDown={keyOpen(c.id)}>
                <span className="cp-rtop"><b title={c.name}>{c.name}</b><span className="cp-status"><i />{STATUS_NAMES[c.status]}</span></span>
                <small title={boxLine(c)}>{boxLine(c)}</small>
                <small>{(counts[c.id]?.started ?? 0).toLocaleString()} sent · {(counts[c.id]?.replied ?? 0).toLocaleString()} replied</small>
              </div>
            ))}
            {!rail.length ? <p className="cp-muted">No campaigns match.</p> : null}
          </div>
        </aside>

        <div className="cp-center">{detail}</div>

        <aside className="cp-insp" aria-label="Campaign overview">
          <section>
            <h3>Status</h3>
            <p className={`cp-istatus t-${toneOf(current)}`}><i />{STATUS_NAMES[current.status]}</p>
            <p className="cp-isub">{current.paused_reason || say[current.status]}</p>
          </section>
          <section>
            <h3>Email accounts</h3>
            {mine.map((b) => (
              <div key={b.id} className="cp-ibox">
                <span className="cp-av" aria-hidden="true">{b.email.slice(0, 1).toUpperCase()}</span>
                <span><b title={b.email}>{b.email}</b><small>{today[b.id]?.limit_today ?? b.daily_limit} today · up to {b.daily_limit} a day</small></span>
              </div>
            ))}
            {!mine.length ? <p className="cp-isub">No email account linked.</p> : null}
          </section>
          <section>
            <h3>Schedule</h3>
            <dl className="cp-kv">
              <dt>Sending hours</dt><dd>{current.window_start}:00 – {current.window_end}:00</dd>
              <dt>Days</dt><dd>{current.weekdays_only ? "Weekdays only" : "Every day"}</dd>
              <dt>Time zone</dt><dd>{current.time_zone || "Local"}</dd>
            </dl>
          </section>
          <section>
            <h3>Campaign</h3>
            <dl className="cp-kv">
              <dt>Sequence</dt><dd>{seq?.name ?? "None"}</dd>
              <dt>Leads</dt><dd>{(k.total ?? 0).toLocaleString()}</dd>
              <dt>Bounced</dt><dd>{(k.bounced ?? 0).toLocaleString()}</dd>
              <dt>Unsubscribed</dt><dd>{(k.unsubscribed ?? 0).toLocaleString()}</dd>
            </dl>
          </section>
        </aside>
      </div>
    );
  }

  async function restore(id: string, name: string) {
    const { error } = await sb().rpc("restore_campaign", { campaign: id });
    if (error) { toast(error.message); return; }
    toast(`Restored "${name}" as not started.`);
    setDeleted((d) => (d ?? []).filter((x) => x.campaign_id !== id));
    await load(); setOpen(id);
  }
  const shown = list.filter((c) => (show === "all" || c.status === show) && (!q || (c.name ?? "").toLowerCase().includes(q.trim().toLowerCase())));
  const SHOWS = [["all", "All"], ["running", "Sending"], ["draft", "Not started"], ["paused", "Paused"], ["stopped", "Stopped"], ["done", "Finished"]] as [Show, string][];
  const pct = (c: Campaign) => { const k = counts[c.id] ?? {}; return k.total ? Math.round(((k.started ?? 0) / k.total) * 100) : 0; };
  const ICON: Record<CampaignStatus, typeof Send> = { running: Send, paused: Pause, draft: PenLine, stopped: Ban, done: CircleCheck };
  const sending = list.filter((c) => c.status === "running").length;
  const ic = (c: Campaign) => { const I = ICON[c.status]; return <span className="cp-ic" aria-hidden="true"><I size={16} strokeWidth={1.8} /></span>; };
  const sub = (c: Campaign) => c.paused_reason ? <small className="cp-warn" title={c.paused_reason}>{c.paused_reason}</small> : <small title={boxLine(c)}>{boxLine(c)}</small>;
  return (
    <div className="app-page cp-page">
      <header className="cp-head">
        <div>
          <h1>Campaigns <Tip text={HELP} /></h1>
          <p>{list.length ? `${list.length} ${list.length === 1 ? "campaign" : "campaigns"} · ${sending} sending now` : "Send your written emails from your email accounts."}</p>
        </div>
        <div className="cp-tools">
          <label className="cp-search"><Search size={16} strokeWidth={1.8} aria-hidden="true" />
            <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search campaigns" aria-label="Search campaigns" autoComplete="off" name="kestrel-search" data-1p-ignore data-lpignore="true" /></label>
          <button type="button" className="cp-ib" aria-label="Refresh" title="Refresh (also refreshes by itself every 15 seconds)" onClick={() => { load(); toast("Refreshed."); }}><RefreshCw size={16} strokeWidth={1.8} /></button>
          {editable ? <button type="button" className="cp-btn primary" onClick={() => setNaming("")}><Plus size={16} strokeWidth={2} aria-hidden="true" /> Add campaign</button> : null}
        </div>
      </header>
      {!okBoxes.length ? <p className="cp-note"><Mail size={16} strokeWidth={1.8} aria-hidden="true" /> Add and test an email account first. <button type="button" className="cp-link" onClick={() => go("mailboxes")}>Open Email accounts</button></p> : null}
      {naming !== null ? (
        <form className="cp-new" onSubmit={create}>
          <input autoFocus value={naming} maxLength={80} placeholder="Campaign name, for example Video agencies, London" aria-label="Campaign name" onChange={(e) => setNaming(e.target.value)} />
          <button type="submit" className="cp-btn primary">Continue</button>
          <button type="button" className="cp-btn" onClick={() => setNaming(null)}>Cancel</button>
        </form>
      ) : null}
      <div className="cp-toolbar">
        <div className="cp-tabs" role="tablist" aria-label="Show">
          {SHOWS.map(([id, name]) => (
            <button key={id} type="button" role="tab" aria-selected={show === id} className={`cp-tab${show === id ? " on" : ""}`} onClick={() => setShow(id)}>
              {name} <small>{id === "all" ? list.length : list.filter((c) => c.status === id).length}</small></button>
          ))}
        </div>
        <div className="cp-views" role="group" aria-label="Layout">
          <button type="button" aria-pressed={layout === "list"} className={`cp-ib${layout === "list" ? " on" : ""}`} aria-label="List" title="List" onClick={() => setLayout("list")}><List size={16} strokeWidth={1.8} /></button>
          <button type="button" aria-pressed={layout === "grid"} className={`cp-ib${layout === "grid" ? " on" : ""}`} aria-label="Grid" title="Grid" onClick={() => setLayout("grid")}><LayoutGrid size={16} strokeWidth={1.8} /></button>
        </div>
      </div>
      {!shown.length ? null : layout === "grid" ? (
        <div className="cp-grid">
          {shown.map((c) => {
            const k = counts[c.id] ?? {}, started = k.started ?? 0, p = pct(c), seq = sequences.find((x) => x.id === c.sequence_id);
            return (
              <div key={c.id} role="button" tabIndex={0} className={`cp-card t-${toneOf(c)}`} onClick={() => setOpen(c.id)} onKeyDown={keyOpen(c.id)} aria-label={`Open ${c.name}`}>
                <div className="cp-ctop">
                  {ic(c)}
                  <span className="cp-name"><b title={c.name}>{c.name}</b>{sub(c)}</span>
                  <ChevronRight className="cp-chev" size={16} strokeWidth={1.8} aria-hidden="true" />
                </div>
                <p className="cp-desc">{seq ? `Sequence “${seq.name}”` : "No sequence yet"} · {c.window_start}:00–{c.window_end}:00{c.weekdays_only ? " on weekdays" : " every day"}{c.status === "draft" && !testOk(c, list, now) ? " · test not sent" : ""}</p>
                <span className="cp-bar" role="progressbar" aria-valuenow={p} aria-valuemin={0} aria-valuemax={100} aria-label="Progress"><i style={{ width: `${p}%` }} /></span>
                <div className="cp-cfoot">
                  <span className="cp-status"><i />{STATUS_NAMES[c.status]}</span>
                  <span className="cp-nums" title={`${started} of ${k.total ?? 0} leads emailed · ${k.replied ?? 0} replied`}><b>{started.toLocaleString()}</b> sent · <b>{(k.replied ?? 0).toLocaleString()}</b> replied</span>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="cp-table" role="list">
          <div className="cp-thead" aria-hidden="true"><span>Campaign</span><span>Status</span><span>Progress</span><span>Sent</span><span>Replied</span><span>Bounced</span><span>Unsubscribed</span><span /></div>
          {shown.map((c) => {
            const k = counts[c.id] ?? {}, started = k.started ?? 0, p = pct(c);
            return (
              <div key={c.id} role="listitem" className={`cp-row t-${toneOf(c)}`}>
                <div role="button" tabIndex={0} className="cp-rowbtn" onClick={() => setOpen(c.id)} onKeyDown={keyOpen(c.id)} aria-label={`Open ${c.name}`}>
                  <span className="cp-cell cp-first">{ic(c)}<span className="cp-name"><b title={c.name}>{c.name}</b>{sub(c)}</span></span>
                  <span className="cp-cell"><span className="cp-status"><i />{STATUS_NAMES[c.status]}</span></span>
                  <span className="cp-cell cp-prog"><span className="cp-bar"><i style={{ width: `${p}%` }} /></span><small>{k.total ? `${p}%` : "—"}</small></span>
                  <span className="cp-cell cp-num" data-l="Sent"><b>{started.toLocaleString()}</b>{k.total ? <small>of {k.total.toLocaleString()}</small> : null}</span>
                  <span className="cp-cell cp-num" data-l="Replied"><b>{(k.replied ?? 0).toLocaleString()}</b>{started ? <small>{rate(k.replied ?? 0, started)}</small> : null}</span>
                  <span className="cp-cell cp-num" data-l="Bounced"><b>{(k.bounced ?? 0).toLocaleString()}</b></span>
                  <span className="cp-cell cp-num" data-l="Unsubscribed"><b>{(k.unsubscribed ?? 0).toLocaleString()}</b></span>
                  <ChevronRight className="cp-chev" size={16} strokeWidth={1.8} aria-hidden="true" />
                </div>
              </div>
            );
          })}
        </div>
      )}
      {!list.length ? <div className="cp-empty"><b>No campaigns yet</b><span>Click Add campaign and give it a name. Then choose leads, check the sequence, set the schedule and send a test to yourself.</span>{editable ? <button type="button" className="cp-btn primary" onClick={() => setNaming("")}><Plus size={16} strokeWidth={2} aria-hidden="true" /> Make your first campaign</button> : null}</div>
        : !shown.length ? <div className="cp-empty"><b>No campaigns match</b><span>Try another status or search.</span></div> : null}
      {deleted?.length ? (
        <details className="cp-deleted">
          <summary>Recently deleted ({deleted.length}) <Tip text="Every deleted campaign is kept here for 90 days with who deleted it. A campaign that never had leads can be restored for 30 days; one that had leads lost its sending history when it was deleted." /></summary>
          <ul>{deleted.map((d) => (
            <li key={d.campaign_id}><span><b>{d.name}</b><small>{STATUS_NAMES[d.status as keyof typeof STATUS_NAMES] ?? d.status} · deleted {new Date(d.deleted_at).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })} by {d.deleted_by}{d.leads ? ` · ${d.leads} leads, ${d.sent} emailed` : ""}</small></span>
              {d.can_restore && editable ? <button type="button" className="cp-link" onClick={() => restore(d.campaign_id, d.name)}>Restore</button> : <small>{d.leads ? "Had leads" : "Too old"}</small>}</li>
          ))}</ul>
        </details>) : null}
    </div>
  );
}
