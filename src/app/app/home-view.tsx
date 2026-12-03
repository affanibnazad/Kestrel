"use client";

import { useEffect, useMemo, useState } from "react";
import { ArrowDown, ArrowUp, AtSign, ChevronDown, ChevronRight, Download, Plus, Search, Send, ShieldCheck, Sparkles, Workflow, Check } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { Tip } from "@/components/ui";
import { BarChart } from "@/components/kit-charts";
import { RANGES, countByDay, dayLabel, mailByDay, pctLabel, type Change, type MailDay, type Range } from "@/lib/dashboard";
import { funnelBottlenecks, funnelNextSteps, type FunnelSummary } from "@/lib/funnel";
import { aboutReady, cleanAbout } from "@/lib/about";
import { TRIAL_DAYS } from "@/lib/plans";
import { csvCell } from "@/lib/csv-cell";
import type { LeadRow } from "@/lib/leads";
import { BizAvatar, siteOfEmail } from "./biz";
import type { Account } from "./shell";

// Home U3 (Affan, 3 Dec): one calm page in the same flat language as Replies and Campaigns.
// Setup (while unfinished) → four numbers → activity + what needs you → latest leads + replies → funnel, AI fit, quick actions.
// Real data only; the example workspace (demo) shows fixed example numbers.
type Reply = { id: string; campaign_lead_id: string | null; from_email: string; snippet: string | null; received_at: string | null; handled: boolean; name?: string | null; stage?: string | null };
type Camp = { id: string; name: string; status: string; paused_reason: string | null };
type Box = { id: string; email: string; status: string; imap_ok: boolean | null };
type Today = { id: string; limit_today: number; sent_24h: number };
type Live = { camps: Camp[]; boxes: Box[]; today: Today[]; replies: Reply[] };
type Tone = "green" | "blue" | "orange" | "red" | "none";

const STAGE: Record<string, [string, Tone]> = {
  interested: ["Interested", "green"], meeting: ["Meeting", "blue"], won: ["Won", "green"], not_now: ["Not now", "orange"],
  not_interested: ["Not interested", "red"], wrong_person: ["Wrong person", "orange"], lost: ["Lost", "red"], out_of_office: ["Out of office", "orange"],
};
const FIT: Record<string, [string, Tone]> = { Good: ["Good", "green"], Maybe: ["Maybe", "orange"], No: ["No", "red"] };

// Example workspace only (logged out + demo allowed): steady made-up numbers, the same on every load.
function demoMail(range: Range): MailDay[] {
  return Array.from({ length: range * 2 }, (_, i) => {
    const s = 28 + ((i * 37) % 23);
    return { day: new Date(Date.now() - i * 864e5).toISOString().slice(0, 10), first_sent: s, follow_ups: Math.round(s * 0.6), replies: 1 + ((i * 7) % 5) };
  });
}
function demoDates(range: Range, good: boolean, now: number): string[] {
  const out: string[] = [];
  for (let i = 0; i < range * 2; i++) { const n = good ? 1 + ((i * 3) % 4) : 4 + ((i * 5) % 9), d = new Date(now - i * 864e5).toISOString(); for (let k = 0; k < n; k++) out.push(d); }
  return out;
}
const DEMO: Live = {
  camps: [{ id: "c1", name: "Video agencies, London", status: "running", paused_reason: null }, { id: "c2", name: "Cafés, Manchester", status: "paused", paused_reason: "Bounces above 5%" }],
  boxes: [{ id: "b1", email: "alex@northlight-studio.test", status: "ok", imap_ok: true }, { id: "b2", email: "sam@northlight-mail.test", status: "ok", imap_ok: true }],
  today: [{ id: "b1", limit_today: 25, sent_24h: 18 }, { id: "b2", limit_today: 13, sent_24h: 4 }],
  replies: [
    { id: "r1", campaign_lead_id: "c1", from_email: "maya@northlight-example.test", snippet: "Yes, happy to talk next week.", received_at: new Date(Date.now() - 3 * 3600e3).toISOString(), handled: false, name: "Northlight Studio (example)", stage: "interested" },
    { id: "r2", campaign_lead_id: "c2", from_email: "tom@harbour-example.test", snippet: "Not right now, thanks.", received_at: new Date(Date.now() - 26 * 3600e3).toISOString(), handled: true, name: "Harbour Social (example)", stage: "not_now" },
    { id: "r3", campaign_lead_id: "c3", from_email: "ana@fieldhouse-example.test", snippet: "Can you send examples?", received_at: new Date(Date.now() - 50 * 3600e3).toISOString(), handled: false, name: "Fieldhouse Media (example)", stage: "meeting" },
  ],
};
const DEMO_FUNNEL: FunnelSummary = { unreviewed: 6, stuck_review: 2, needs_email: 4, needs_write: 8, held_qc: 0, ready_send: 12, in_outreach: 22, replied: 4, meetings: 2, won: 1, won_value: 2400, lost: 0, campaigns_running: 2, campaigns_paused: 1, sent_today: 18, replies_today: 1 };

const when = (s: string | null, now: number) => {
  if (!s || !now) return "";
  const m = Math.round((now - Date.parse(s)) / 60000);
  return m < 60 ? `${Math.max(1, m)} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : new Date(s).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
};
const key = (fn: () => void) => (e: React.KeyboardEvent) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); fn(); } };

function Delta({ c }: { c: Change }) {
  const label = pctLabel(c);
  if (label === "—") return <span className="hm-delta">—</span>;
  if (label === "New") return <span className="hm-delta up">New</span>;
  return <span className={`hm-delta ${c.up ? "up" : "down"}`}>{c.up ? <ArrowUp size={12} strokeWidth={2.2} aria-hidden="true" /> : <ArrowDown size={12} strokeWidth={2.2} aria-hidden="true" />}{label.replace(/^[+-]/, "")}</span>;
}

export default function HomeView({ account, leads, loaded, email, go, demo, onSpam, onLead }: {
  account: Account | null; leads: LeadRow[]; loaded: boolean; email: string; go: (id: string) => void; demo: boolean; onSpam: () => void; onLead: (id: string) => void;
}) {
  const teamId = account?.team_id;
  const [now, setNow] = useState(0);   // the clock is read after the page opens (no clock during server render)
  useEffect(() => { Promise.resolve().then(() => setNow(Date.now())); }, []);
  const [range, setRange] = useState<Range>(7);
  const [mail, setMail] = useState<MailDay[]>([]);
  const [d, setD] = useState<Live | null>(null);
  const [funnel, setFunnel] = useState<FunnelSummary | null>(null);
  const [ext, setExt] = useState(false);
  const [setup, setSetup] = useState({ business: false, offer: false });

  // Emails and replies per day for the chosen period (and the period before, for the change).
  useEffect(() => {
    if (demo || !teamId) { Promise.resolve().then(() => setMail(demoMail(range))); return; }
    let live = true;
    supabaseBrowser().rpc("mail_daily", { days: Math.min(180, range * 2) }).then(({ data }) => { if (live) setMail((data ?? []) as MailDay[]); });
    return () => { live = false; };
  }, [demo, teamId, range]);

  // Campaigns, email accounts, today's sending, replies, the funnel and the setup steps. Any missing part is skipped.
  useEffect(() => {
    if (demo || !teamId) { Promise.resolve().then(() => { setD(DEMO); setFunnel(DEMO_FUNNEL); }); return; }
    let live = true;
    const sb = supabaseBrowser();
    Promise.all([
      sb.from("campaigns").select("id,name,status,paused_reason").order("created_at", { ascending: false }).limit(50),
      sb.from("mailboxes").select("id,email,status,imap_ok"),
      sb.rpc("mailbox_today"),
      sb.from("mail_replies").select("id,campaign_lead_id,from_email,snippet,received_at,handled").eq("kind", "reply").order("received_at", { ascending: false }).limit(50),
    ]).then(async ([c, b, t, r]) => {
      const replies = (r.data ?? []) as Reply[];
      const ids = [...new Set(replies.slice(0, 5).map((x) => x.campaign_lead_id).filter(Boolean))] as string[];
      const { data: cl } = ids.length ? await sb.from("campaign_leads").select("id,lead_name,stage").in("id", ids) : { data: [] };
      const by = new Map(((cl ?? []) as { id: string; lead_name: string | null; stage: string | null }[]).map((x) => [x.id, x]));
      if (!live) return;
      setD({ camps: (c.data ?? []) as Camp[], boxes: (b.data ?? []) as Box[], today: (t.data ?? []) as Today[],
        replies: replies.map((x) => ({ ...x, name: x.campaign_lead_id ? by.get(x.campaign_lead_id)?.lead_name : null, stage: x.campaign_lead_id ? by.get(x.campaign_lead_id)?.stage : null })) });
    }).catch(() => { if (live) setD({ camps: [], boxes: [], today: [], replies: [] }); });
    sb.rpc("funnel_summary", { team: teamId }).then(({ data, error }) => { if (live && !error && data && typeof data === "object") setFunnel(data as FunnelSummary); });
    sb.from("extension_keys").select("id").limit(1).then(({ data }) => { if (live) setExt((data ?? []).length > 0); });
    Promise.all([sb.from("team_about").select("about").maybeSingle(), sb.from("offer_profiles").select("id").limit(1)])
      .then(([a, o]) => { if (live) setSetup({ business: aboutReady(a.data ? cleanAbout(a.data) : null), offer: (o.data ?? []).length > 0 }); });
    return () => { live = false; };
  }, [demo, teamId]);

  const liveLeads = useMemo(() => leads.filter((l) => l.status !== "removed"), [leads]);
  const added = useMemo(() => countByDay(demo ? (now ? demoDates(range, false, now) : []) : liveLeads.map((l) => l.created_at), range, now), [demo, liveLeads, range, now]);
  const good = useMemo(() => countByDay(demo ? (now ? demoDates(range, true, now) : []) : liveLeads.filter((l) => l.verdict === "Good").map((l) => l.created_at), range, now), [demo, liveLeads, range, now]);
  const m = useMemo(() => mailByDay(mail, range, now), [mail, range, now]);
  const latest = useMemo(() => [...liveLeads].sort((a, b) => (a.created_at < b.created_at ? 1 : -1)).slice(0, 5), [liveLeads]);
  const fit = { Good: 0, Maybe: 0, No: 0, none: 0 };
  for (const l of liveLeads) fit[(l.verdict ?? "none") as keyof typeof fit]++;

  // Setup steps (the first unfinished one is the main action).
  const boxOk = (d?.boxes ?? []).some((b) => b.status === "ok" && b.imap_ok === true);
  const fromExtension = leads.some((l) => ["maps", "search", "youtube", "osm", "jobs", "companies", "podcasts", "page", "sites", "site"].includes(l.source ?? ""));
  const steps: { done: boolean; label: string; help: string; action: [string, () => void] }[] = [
    { done: demo || setup.business, label: "Describe your business", help: "What you do, your website, sender details, proof and tone, on the Your business page. Kestrel's AI reads it for everything.", action: ["Open", () => go("about")] },
    { done: demo || setup.offer, label: "Save your offer", help: "What you sell and who buys it. The AI judges every lead against it and writes for it.", action: ["Add offer", () => go("about")] },
    { done: demo || boxOk, label: "Add an email account", help: "The inbox Kestrel sends from and reads replies in. Add it, then click Send test to me.", action: ["Add", () => go("mailboxes")] },
    { done: ext || fromExtension, label: "Install the Kestrel extension", help: "The extension collects leads in your own browser from Google Maps, Search, YouTube, OpenStreetMap and more. Download it, unzip, and load it in Brave or Chrome (about one minute).", action: ["Download", () => go("get")] },
    { done: ext, label: "Connect the extension to this App", help: "Your leads then arrive here by themselves, and your team shares one search progress.", action: ["Connect", () => go("get")] },
    { done: leads.length > 0, label: "Run your first search", help: "Open the extension on Google Maps or Search and collect your first leads, or import leads to try the App.", action: ["Find leads", () => go("import")] },
    { done: Boolean(account?.chosen_plan) || (account?.plan ?? "trial") !== "trial", label: "Choose a plan", help: `Your ${TRIAL_DAYS}-day trial includes everything. Pick the plan you want to keep.`, action: ["See plans", () => go("plan")] },
    { done: (account?.members?.length ?? 0) > 1, label: "Invite your team", help: "Send your team's join link. Everyone works on the same leads.", action: ["Invite", () => go("team")] },
  ];
  const doneCount = steps.filter((s) => s.done).length;
  const next = steps.find((s) => !s.done);

  // What needs you, and today's sending.
  const waiting = (d?.replies ?? []).filter((r) => !r.handled);
  const paused = (d?.camps ?? []).filter((c) => c.status === "paused");
  const problem = (d?.boxes ?? []).filter((b) => b.status === "error" || b.status === "paused");
  const ready = (d?.boxes ?? []).filter((b) => b.status === "ok");
  const byBox = new Map((d?.today ?? []).map((t) => [t.id, t]));
  const sentToday = (d?.today ?? []).reduce((n, t) => n + (t.sent_24h ?? 0), 0);
  const cap = ready.reduce((n, b) => n + (byBox.get(b.id)?.limit_today ?? 0), 0);
  const sending = (d?.camps ?? []).filter((c) => c.status === "running").length;
  const todo: { tone: Tone; text: string; action: [string, () => void] }[] = [
    ...(waiting.length ? [{ tone: "blue" as Tone, text: `${waiting.length} ${waiting.length === 1 ? "reply needs" : "replies need"} an answer`, action: ["Open Replies", () => go("inbox")] as [string, () => void] }] : []),
    ...problem.map((b) => ({ tone: "red" as Tone, text: `${b.email} has a problem and is not sending`, action: ["Fix", () => go("mailboxes")] as [string, () => void] })),
    ...paused.map((c) => ({ tone: "orange" as Tone, text: `“${c.name}” is paused${c.paused_reason ? `: ${c.paused_reason}` : ""}`, action: ["Open", () => go("campaigns")] as [string, () => void] })),
  ].slice(0, 5);

  const newWorkspace = account && !demo && loaded && !leads.length && (account.members?.length ?? 1) <= 1 && account.role === "owner";
  const periodName = RANGES.find((r) => r.id === range)?.label.toLowerCase() ?? "";
  const dateLine = now ? new Date(now).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" }) : "";
  const labels = added.days.map((x) => dayLabel(x, range));
  const hasFunnel = Boolean(funnel && (funnel.sent_today || funnel.in_outreach || funnel.replied || funnel.meetings || funnel.won || funnel.ready_send));
  const bottleneck = funnel ? funnelBottlenecks(funnel)[0] : undefined;
  const nextStep = funnel ? funnelNextSteps(funnel)[0] : undefined;

  function newCampaign() { go("campaigns"); setTimeout(() => window.dispatchEvent(new CustomEvent("kestrel-new-campaign")), 0); }
  function download() {
    const rows = [["Day", "Leads added", "Good fit added", "Emails sent", "Replies"], ...added.days.map((x, i) => [x, added.counts[i], good.counts[i], m.sent[i], m.replies[i]])];
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([rows.map((r) => r.map(csvCell).join(",")).join("\r\n")], { type: "text/csv;charset=utf-8" }));
    a.download = `kestrel-overview-${added.days[added.days.length - 1]}.csv`; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  const stats: [string, number, Change, string][] = [
    ["Leads added", added.total.value, added.total, "all"],
    ["Good fit", good.total.value, good.total, "all"],
    ["Emails sent", m.totalSent.value, m.totalSent, "analytics"],
    ["Replies", m.totalReplies.value, m.totalReplies, "inbox"],
  ];
  const fitRows: [string, number, Tone][] = [["Good", fit.Good, "green"], ["Maybe", fit.Maybe, "orange"], ["No", fit.No, "red"], ["Not scored", fit.none, "none"]];
  const quick: [typeof Send, string, () => void][] = [
    [Sparkles, "Ask Kestrel AI", () => go("ai")], [Workflow, "Write a sequence", () => go("sequences")], [ShieldCheck, "Check an email for spam", onSpam],
    [AtSign, "Add an email account", () => go("mailboxes")], [Search, "Find more leads", () => go("progress")],
  ];

  return (
    <div className="app-page home hm-page">
      <header className="hm-head">
        <div>
          <h1>Home</h1>
          <p>{dateLine}{dateLine ? " · " : ""}{waiting.length ? `${waiting.length} ${waiting.length === 1 ? "reply waits" : "replies wait"} for you` : "Nothing waits for you right now"}</p>
        </div>
        <div className="hm-tools">
          <label className="hm-select"><span className="sr-only">Period</span>
            <select value={range} onChange={(e) => setRange(Number(e.target.value) as Range)}>{RANGES.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}</select>
            <ChevronDown className="hm-caret" size={14} strokeWidth={2} aria-hidden="true" />
          </label>
          <button type="button" className="hm-ib" aria-label="Download these numbers (CSV)" title="Download these numbers (CSV)" onClick={download}><Download size={16} strokeWidth={1.8} /></button>
          <button type="button" className="hm-btn primary" onClick={newCampaign}><Plus size={16} strokeWidth={2} aria-hidden="true" /> New campaign</button>
        </div>
      </header>

      {newWorkspace ? <p className="hm-note">This is a new workspace, <b>{account.team_name}</b>, for {email}. Meant to join your team&apos;s workspace instead? Sign out and sign in with the email your team uses, or ask your team owner for the join link.</p> : null}

      {next ? (
        <section className="hm-panel hm-setup" aria-label="Set up Kestrel">
          <div className="hm-setup-top">
            <div className="hm-setup-t">
              <h2>Set up Kestrel</h2>
              <p>{doneCount} of {steps.length} done · Next: <b>{next.label}</b> <Tip text={next.help} /></p>
            </div>
            <button type="button" className="hm-btn primary" onClick={next.action[1]}>{next.action[0]}</button>
          </div>
          <span className="hm-bar" role="progressbar" aria-valuenow={doneCount} aria-valuemin={0} aria-valuemax={steps.length} aria-label="Setup progress"><i style={{ width: `${(100 * doneCount) / steps.length}%` }} /></span>
          <details className="hm-steps">
            <summary>Show all steps <ChevronRight size={14} strokeWidth={2} aria-hidden="true" /></summary>
            <ol>
              {steps.map((s) => (
                <li key={s.label} className={s.done ? "done" : ""}>
                  <span className="hm-check" aria-hidden="true">{s.done ? <Check size={12} strokeWidth={2.6} /> : null}</span>
                  <span className="hm-step-t">{s.label} <Tip text={s.help} /></span>
                  {s.done ? <small>Done</small> : <button type="button" className="hm-btn sm" onClick={s.action[1]}>{s.action[0]}</button>}
                </li>
              ))}
            </ol>
          </details>
        </section>
      ) : null}

      <section className="hm-stats" aria-label={`Numbers for the ${periodName}`}>
        {stats.map(([label, value, c, to]) => (
          <div key={label} role="button" tabIndex={0} className="hm-stat" onClick={() => go(to)} onKeyDown={key(() => go(to))}>
            <small>{label}</small>
            <b>{value.toLocaleString()}</b>
            <span><Delta c={c} /> <em>vs previous {range} days</em></span>
          </div>
        ))}
      </section>

      <div className="hm-row hm-two">
        <section className="hm-panel">
          <div className="hm-ph"><h2>Activity</h2><div className="hm-legend"><span><i className="a" />Emails sent</span><span><i className="b" />Replies</span></div></div>
          <div className="hm-chart"><BarChart stacked title="Emails sent and replies per day" labels={labels} series={[{ name: "Emails sent", values: m.sent, tone: "a" }, { name: "Replies", values: m.replies, tone: "b" }]} /></div>
        </section>
        <section className="hm-panel">
          <div className="hm-ph"><h2>Needs your attention</h2><small>{d ? (todo.length ? `${todo.length}` : "All clear") : ""}</small></div>
          {!d ? <p className="hm-muted">Loading…</p> : todo.length ? (
            <ul className="hm-list">{todo.map((t) => (
              <li key={t.text} className={`hm-todo t-${t.tone}`}><i aria-hidden="true" /><span>{t.text}</span><button type="button" className="hm-btn sm" onClick={t.action[1]}>{t.action[0]}</button></li>
            ))}</ul>
          ) : <p className="hm-muted">Nothing waits for you. Replies, account problems and paused campaigns show here.</p>}
          <h3 className="hm-sub">Today <Tip text="Last 24 hours. Capacity is today's sending limit of the email accounts that are ready, with ramp-up." /></h3>
          <dl className="hm-kv">
            <dt>Emails sent</dt><dd>{sentToday.toLocaleString()} <small>of {cap.toLocaleString()}</small></dd>
            <dt>Campaigns sending</dt><dd>{sending}</dd>
            <dt>Email accounts ready</dt><dd>{ready.length} <small>of {(d?.boxes ?? []).length}</small></dd>
          </dl>
        </section>
      </div>

      <div className="hm-row hm-two">
        <section className="hm-panel">
          <div className="hm-ph"><h2>Latest leads</h2><button type="button" className="hm-link" onClick={() => go("all")}>All leads</button></div>
          {latest.length ? (
            <ul className="hm-list">{latest.map((l) => {
              const [fl, ft] = FIT[l.verdict ?? ""] ?? ["Not scored", "none" as Tone];
              return (
                <li key={l.id}><div role="button" tabIndex={0} className="hm-item" onClick={() => onLead(l.id)} onKeyDown={key(() => onLead(l.id))}>
                  <BizAvatar name={l.name} website={l.website || siteOfEmail(l.email)} size={32} />
                  <span className="hm-it"><b>{l.name || l.email || "Unnamed"}</b><small>{[l.category, l.location].filter(Boolean).join(" · ") || "—"}</small></span>
                  <span className={`hm-tag t-${ft}`}><i />{fl}</span>
                  <small className="hm-date">{new Date(l.created_at).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}</small>
                  <ChevronRight className="hm-chev" size={16} strokeWidth={1.8} aria-hidden="true" />
                </div></li>
              );
            })}</ul>
          ) : <p className="hm-muted">No leads yet. Collect some with the Kestrel extension.</p>}
        </section>
        <section className="hm-panel">
          <div className="hm-ph"><h2>Latest replies</h2><button type="button" className="hm-link" onClick={() => go("inbox")}>Replies</button></div>
          {d?.replies.length ? (
            <ul className="hm-list">{d.replies.slice(0, 5).map((r) => {
              const [sl, st] = STAGE[r.stage ?? ""] ?? (r.handled ? ["Answered", "none" as Tone] : ["New reply", "blue" as Tone]);
              return (
                <li key={r.id}><div role="button" tabIndex={0} className="hm-item" onClick={() => go("inbox")} onKeyDown={key(() => go("inbox"))}>
                  <BizAvatar name={r.name || r.from_email} website={siteOfEmail(r.from_email)} size={32} />
                  <span className="hm-it"><b>{r.name || r.from_email}</b><small>{r.snippet || when(r.received_at, now)}</small></span>
                  <span className="hm-side"><span className={`hm-tag t-${st}`}><i />{sl}</span><small>{when(r.received_at, now)}</small></span>
                </div></li>
              );
            })}</ul>
          ) : <p className="hm-muted">{d ? "No replies yet. They show here as soon as someone answers a campaign." : "Loading…"}</p>}
        </section>
      </div>

      <div className="hm-row hm-three">
        {funnel ? (
          <section className="hm-panel funnel-card" data-testid="funnel-card">
            <div className="hm-ph"><h2>Funnel</h2><small>{hasFunnel ? "Now" : "All quiet"}</small></div>
            {hasFunnel ? (
              <>
                <ol className="hm-funnel">
                  {([["In outreach", funnel.in_outreach], ["Replied", funnel.replied], ["Meeting", funnel.meetings], ["Won", funnel.won]] as [string, number][]).map(([n, v]) => (
                    <li key={n}><b>{v.toLocaleString()}</b><small>{n}</small></li>
                  ))}
                </ol>
                {bottleneck ? <p className="hm-fl"><span className="t-orange">Bottleneck</span>{bottleneck}</p> : null}
                {nextStep ? <p className="hm-fl"><span className="t-blue">Next step</span>{nextStep}</p> : null}
              </>
            ) : <p className="hm-muted">Once campaigns send and leads reply, your funnel and bottlenecks show here.</p>}
          </section>
        ) : null}
        <section className="hm-panel">
          <div className="hm-ph"><h2>AI fit</h2><small>{liveLeads.length.toLocaleString()} leads</small></div>
          <span className="hm-split" role="img" aria-label={fitRows.map(([n, v]) => `${n}: ${v}`).join(", ")}>
            {liveLeads.length ? fitRows.map(([n, v, t]) => v ? <i key={n} className={`t-${t}`} style={{ flexGrow: v }} /> : null) : null}
          </span>
          <dl className="hm-kv">{fitRows.map(([n, v, t]) => (
            <div key={n} className="hm-kvr"><dt><span className={`hm-tag t-${t}`}><i />{n}</span></dt><dd>{v.toLocaleString()}</dd></div>
          ))}</dl>
        </section>
        <section className="hm-panel">
          <div className="hm-ph"><h2>Quick actions</h2></div>
          <ul className="hm-list">{quick.map(([I, label, fn]) => (
            <li key={label}><div role="button" tabIndex={0} className="hm-item hm-quick" onClick={fn} onKeyDown={key(fn)}>
              <span className="hm-qi" aria-hidden="true"><I size={16} strokeWidth={1.8} /></span><span className="hm-it"><b>{label}</b></span>
              <ChevronRight className="hm-chev" size={16} strokeWidth={1.8} aria-hidden="true" />
            </div></li>
          ))}</ul>
        </section>
      </div>
    </div>
  );
}
