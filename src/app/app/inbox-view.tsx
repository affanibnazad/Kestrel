"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Tip } from "@/components/ui";
import { Bell, Check, CheckCheck, Clock, Inbox, List, ListFilter, Mail, MoreHorizontal, ChevronLeft, RefreshCw, Search, Send, Sparkles, UserRound, CircleCheck, Eye, Reply } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { STAGES, stageName, type Stage } from "@/lib/campaign";
import ReplyThread from "./reply-thread";
import { BizAvatar, siteOfEmail } from "./biz";
import { LABEL_NAME, isLabel, type Label } from "@/lib/inbox";
import { useAlertsSetting } from "./reply-alerts";
import ReplyBox from "./reply-box";
import { setAskFocus } from "@/lib/ask-focus";

// Replies (U3, Affan 3 Dec) = the locked reference docs/ui-reference/replies.html. Three panes:
// 1 list (search, icon tabs To answer / All / Snoozed, campaign + account filters, rows with a colored label dot),
// 2 conversation (Kestrel AI label suggestion, chat bubbles, composer), 3 lead details (status, campaign, activity, note).
type Conv = { id: string; lead_id: string | null; lead_name: string | null; to_email: string; status: string; first_sent_at: string | null; campaign_id: string; mailbox_id: string | null; stage?: Stage | null;
  note?: string | null; assigned_to?: string | null; snoozed_until?: string | null; steps?: Array<{ day?: number; subject?: string; body?: string }> };
type Ev = { campaign_lead_id: string; kind: string; at: string };
type Rep = { id: string; campaign_lead_id: string; kind: string; handled: boolean; received_at: string | null; snippet?: string | null; subject?: string | null; ai_label?: string | null; ai_reason?: string | null; ai_by?: string | null; attachments?: Array<{ name: string; size?: string; url?: string; type?: string }> };
type Person = { id: string; name: string | null; email: string };
type Biz = { name: string | null; category: string | null; location: string | null; verdict: string | null; score: number | null };
type Filter = "all" | "answer" | "replied" | Stage | "seen" | "unseen" | "auto" | "unsubscribed" | "bounced" | "mine" | "snoozed" | `label:${Label}`;
const PRO_COLS = "stage,note,assigned_to,snoozed_until";

const SNOOZES: [string, () => Date][] = [
  ["Until tomorrow 9:00", () => { const d = new Date(); d.setDate(d.getDate() + 1); d.setHours(9, 0, 0, 0); return d; }],
  ["For 3 days", () => new Date(Date.now() + 3 * 86400000)],
  ["For a week", () => new Date(Date.now() + 7 * 86400000)],
  ["Until next Monday 9:00", () => { const d = new Date(); d.setDate(d.getDate() + ((8 - d.getDay()) % 7 || 7)); d.setHours(9, 0, 0, 0); return d; }],
];

const ago = (s: string | null) => {
  if (!s) return "";
  const m = Math.round((Date.now() - Date.parse(s)) / 60000);
  return m < 1 ? "just now" : m < 60 ? `${m}m` : m < 1440 ? `${Math.round(m / 60)}h` : new Date(s).toLocaleDateString(undefined, { day: "numeric", month: "short" });
};
const SEEN_HELP = "Seen = the email's tracking image was loaded (only campaigns with Track opens on). An estimate: Gmail counts only the first open; Apple Mail can load emails by itself.";
const STAGE_HELP = "Your own label for each conversation: it powers the Positive replies number in Analytics. Not interested also stops any follow-ups still planned.";
const CONV_COLS = "id,lead_id,lead_name,to_email,status,first_sent_at,campaign_id,mailbox_id,steps";

function firstLineOf(text?: string | null): string {
  if (!text) return "";
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  return lines[0] ?? "";
}

export default function InboxView({ account, demo, editable, toast }: { account: { role: string; team_id?: string } | null; demo: boolean; editable: boolean; toast: (t: string) => void }) {
  const [convs, setConvs] = useState<Conv[] | null>(null);
  const [events, setEvents] = useState<Ev[]>([]);
  const [replies, setReplies] = useState<Rep[]>([]);
  const [names, setNames] = useState<{ camps: Record<string, string>; boxes: Record<string, string> }>({ camps: {}, boxes: {} });
  const [pick, setPick] = useState<string>("");
  const [filter, setFilter] = useState<Filter>("answer");
  const [camp, setCamp] = useState("");
  const [box, setBox] = useState("");
  const [q, setQ] = useState("");
  const [updated, setUpdated] = useState<Date | null>(null);
  const [noStage, setNoStage] = useState(false);
  const [noPro, setNoPro] = useState(false);
  const [people, setPeople] = useState<Person[]>([]);
  const [me, setMe] = useState("");
  const [note, setNote] = useState<string | null>(null);
  const [alerts, setAlerts] = useAlertsSetting();
  const [labelling, setLabelling] = useState(false);
  const [booking, setBooking] = useState("");
  const [biz, setBiz] = useState<Record<string, Biz>>({});

  const activeTeamRef = useRef(account?.team_id);
  const reqGenRef = useRef(0);
  useEffect(() => {
    if (account?.team_id !== activeTeamRef.current) {
      activeTeamRef.current = account?.team_id;
      reqGenRef.current += 1;
    }
  }, [account?.team_id]);
  useEffect(() => {
    if (demo) { Promise.resolve().then(() => setBooking("https://cal.com/example/15min")); return; }
    supabaseBrowser().from("team_ai").select("booking_link").maybeSingle().then(({ data }) => setBooking(String((data as { booking_link?: string } | null)?.booking_link ?? "")));
  }, [demo]);
  const manage = Boolean(account && ["owner", "manager"].includes(account.role));
  const kitBox = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    if (demo) {
      const now = Date.now(), d = (m: number) => new Date(now - m * 60000).toISOString();
      setConvs([
        { id: "s1", lead_id: null, lead_name: "Sophia Wilson", to_email: "sophia.wilson@innovatorx.test", status: "replied", first_sent_at: d(9), campaign_id: "c1", mailbox_id: "b", stage: "meeting", note: "Excited about the product launch reels.", assigned_to: "me" },
        { id: "s2", lead_id: null, lead_name: "Alexandra Smith", to_email: "alexandra.smith@growthmedia.test", status: "replied", first_sent_at: d(10), campaign_id: "c2", mailbox_id: "b", stage: "interested", assigned_to: "me" },
        { id: "s3", lead_id: null, lead_name: "Michael Brown", to_email: "michael.brown@northlight.test", status: "replied", first_sent_at: d(18), campaign_id: "c3", mailbox_id: "b", stage: "meeting" },
        { id: "s4", lead_id: null, lead_name: "James Johnson", to_email: "jamesjohnson1786@gmail.com", status: "replied", first_sent_at: d(15), campaign_id: "c4", mailbox_id: "b", stage: "interested", note: "Asked for video examples. Send 2 reels.", assigned_to: "me" },
        { id: "s5", lead_id: null, lead_name: "Daniel Martinez", to_email: "daniel.martinez@kuromi.test", status: "active", first_sent_at: d(14), campaign_id: "c5", mailbox_id: "b", stage: null, steps: [{ subject: "Quick question on creative production", body: "Hey Daniel, saw your brand launch and wanted to check if you need help with video production." }] },
        { id: "s6", lead_id: null, lead_name: "Emily Smith", to_email: "emily.smith@discoverymag.test", status: "active", first_sent_at: d(12), campaign_id: "c6", mailbox_id: "b", stage: null, steps: [{ subject: "Brand motion design collaboration", body: "Hi Emily, love Discovery Mag's visual direction. We help editorial teams produce high-retention video stories." }] }
      ]);
      setEvents([
        { campaign_lead_id: "s1", kind: "opened", at: d(8) },
        { campaign_lead_id: "s2", kind: "opened", at: d(7) },
        { campaign_lead_id: "s3", kind: "opened", at: d(12) },
        { campaign_lead_id: "s4", kind: "opened", at: d(14) }
      ]);
      setPeople([{ id: "me", name: "Alex Example", email: "alex@example.test" }, { id: "sam", name: "Sam Teammate", email: "sam@example.test" }]); setMe("me");
      setReplies([
        { id: "r1", campaign_lead_id: "s1", kind: "reply", handled: false, received_at: d(9), snippet: "Hey there, I am thrilled to introduce our new campaign...", ai_label: "meeting", ai_reason: "Booked a demo call", ai_by: "claude-haiku-5-5" },
        { id: "r2", campaign_lead_id: "s2", kind: "reply", handled: false, received_at: d(10), snippet: "Hi Cansaas, Just a quick update regarding our upcoming video collaboration...", ai_label: "interested" },
        { id: "r3", campaign_lead_id: "s3", kind: "reply", handled: true, received_at: d(18), snippet: "Good day team, I had the opportunity to review your reel...", ai_label: "meeting" },
        { id: "r4", campaign_lead_id: "s4", kind: "reply", handled: false, received_at: d(15), snippet: "Hello Cansaas! I hope you're doing well! I'm reaching out to discuss an exciting opportunity to collaborate on a new initiative. At Innovate Solutions, we've been working on a project that aligns closely with your expertise.", ai_label: "interested", ai_reason: "Asks for collaboration scope", ai_by: "claude-haiku-5-5" }
      ]);
      setNames({
        camps: {
          c1: "Product Launch: The Innovator X",
          c2: "Exciting Collaboration Opportunity",
          c3: "Exclusive Interview with CEO",
          c4: "It's Here! The Jeez",
          c5: "Company Retreat Recap",
          c6: "Breaking News: New Discovery"
        },
        boxes: { b: "alex@northlight-studio.test" }
      });
      setUpdated(new Date());
      return;
    }
    const sb = supabaseBrowser();
    const convQ = (cols: string) => sb.from("campaign_leads").select(cols).not("first_sent_at", "is", null).order("first_sent_at", { ascending: false }).limit(2000);
    const repQ = (extra: string) => sb.from("mail_replies").select(`id,campaign_lead_id,kind,handled,received_at,snippet,subject${extra}`).order("received_at", { ascending: false }).limit(2000);
    const currentGen = reqGenRef.current;
    const currentTeam = account?.team_id;
    const isCurrent = () => reqGenRef.current === currentGen && activeTeamRef.current === currentTeam;

    const [c0, e, r0, cs, bs, pp, u] = await Promise.all([
      convQ(`${CONV_COLS},${PRO_COLS}`),
      sb.from("mail_events").select("campaign_lead_id,kind,at").in("kind", ["opened", "sent"]).order("at", { ascending: false }).limit(10000),
      repQ(",ai_label,ai_reason,ai_by"),
      sb.from("campaigns").select("id,name"),
      sb.from("mailboxes").select("id,email"),
      sb.rpc("team_people"),
      sb.auth.getUser(),
    ]);
    if (!isCurrent()) return;
    let c = c0, r = r0;
    if (c0.error) {
      setNoPro(true); c = await convQ(`${CONV_COLS},stage`);
      if (c.error) { c = await convQ(CONV_COLS); setNoStage(true); }
    }
    if (r0.error) { r = await repQ(""); setNoPro(true); }
    if (!isCurrent()) return;
    setPeople((pp.data as Person[] | null) ?? []); setMe(u.data.user?.id ?? "");
    setConvs((c.data as unknown as Conv[] | null) ?? []); setEvents((e.data as Ev[] | null) ?? []); setReplies((r.data as Rep[] | null) ?? []);
    setNames({ camps: Object.fromEntries(((cs.data ?? []) as { id: string; name: string }[]).map((x) => [x.id, x.name])), boxes: Object.fromEntries(((bs.data ?? []) as { id: string; email: string }[]).map((x) => [x.id, x.email])) });
    setUpdated(new Date());
    // The business behind each conversation (name, place, fit) for the list and the details pane.
    const ids = [...new Set(((c.data as unknown as Conv[] | null) ?? []).map((x) => x.lead_id).filter(Boolean) as string[])];
    const found: Record<string, Biz> = {};
    for (let i = 0; i < ids.length; i += 200) {
      const { data } = await sb.from("leads").select("id,name,category,location,verdict,score").in("id", ids.slice(i, i + 200));
      for (const l of (data ?? []) as (Biz & { id: string })[]) found[l.id] = l;
    }
    if (isCurrent()) setBiz(found);
  }, [demo, account]);

  useEffect(() => {
    Promise.resolve().then(load);
    const t = setInterval(() => { if (document.visibilityState === "visible") load(); }, 15000);
    return () => clearInterval(t);
  }, [load]);

  useEffect(() => {
    if (pick && convs && !convs.some((c) => c.id === pick)) {
      Promise.resolve().then(() => setPick(""));
    }
  }, [convs, pick]);

  const [tried, setTried] = useState<Set<string>>(() => new Set());
  const waitingIds = demo || noPro ? "" : replies.filter((r) => r.kind === "reply" && !r.ai_label && !tried.has(r.id)).map((r) => r.id).join(",");
  useEffect(() => {
    if (!waitingIds || labelling) return;
    Promise.resolve().then(async () => {
      setTried((t) => new Set([...t, ...waitingIds.split(",")]));
      setLabelling(true);
      const out = await fetch("/api/mail/label", { method: "POST" }).then((x) => x.json()).catch(() => null) as { labelled?: unknown[] } | null;
      setLabelling(false);
      if (out?.labelled?.length) load();
    });
  }, [waitingIds, labelling, load]);

  const nowMs = updated ? updated.getTime() : 0;
  const all = useMemo(() => (convs ?? []).map((c) => {
    const opens = events.filter((e) => e.campaign_lead_id === c.id && e.kind === "opened");
    const reps = replies.filter((r) => r.campaign_lead_id === c.id);
    const real = reps.filter((r) => r.kind === "reply");
    const last = [c.first_sent_at, opens[0]?.at, reps[0]?.received_at].filter(Boolean).sort().pop() ?? null;
    const snoozed = Boolean(c.snoozed_until && Date.parse(c.snoozed_until) > nowMs);
    const label = real.find((r) => isLabel(r.ai_label))?.ai_label as Label | undefined;
    const firstStepBody = c.steps?.[0]?.body;
    const rawPreview = reps[0]?.snippet || reps[0]?.subject || firstStepBody || "";
    const preview = firstLineOf(rawPreview) || (c.campaign_id ? names.camps[c.campaign_id] ?? "" : "");
    return { c, opens: opens.length, lastOpen: opens[0]?.at ?? null, reps, waiting: real.some((r) => !r.handled) && !snoozed, snoozed, label, replied: real.length > 0, auto: reps.some((r) => r.kind === "auto"), last, preview };
  }), [convs, events, replies, nowMs, names.camps]);

  const scoped = all.filter((x) => (!camp || x.c.campaign_id === camp) && (!box || x.c.mailbox_id === box)
    && (!q || `${x.c.lead_name ?? ""} ${x.c.to_email} ${names.camps[x.c.campaign_id] ?? ""}`.toLowerCase().includes(q.trim().toLowerCase())));

  const test = (f: Filter, x: (typeof all)[number]) => f === "all" ? true : f === "answer" ? x.waiting : f === "replied" ? x.replied : f === "seen" ? x.opens > 0
    : f === "unseen" ? x.opens === 0 && !x.replied : f === "auto" ? x.auto : f === "unsubscribed" || f === "bounced" ? x.c.status === f
    : f === "mine" ? Boolean(me) && x.c.assigned_to === me : f === "snoozed" ? x.snoozed : f.startsWith("label:") ? x.label === f.slice(6) : x.c.stage === f;

  const rows = scoped.filter((x) => test(filter, x)).sort((a, b) => Number(b.waiting) - Number(a.waiting) || String(b.last).localeCompare(String(a.last)));
  const n = (f: Filter) => scoped.filter((x) => test(f, x)).length;
  const open = all.find((x) => x.c.id === pick) ?? null;
  // Kestrel AI's panel on this page talks about the reply that is open.
  useEffect(() => { setAskFocus({ conversation_id: pick || null }); return () => setAskFocus({ conversation_id: null }); }, [pick]);
  const answerable = open?.reps.find((r) => r.kind === "reply") ?? null;

  const firstId = rows[0]?.c.id ?? "";
  useEffect(() => {
    if (!pick && firstId && window.innerWidth > 900) Promise.resolve().then(() => setPick(firstId));
  }, [pick, firstId]);

  const choose = (id: string) => { setPick(id); setNote(null); };
  const when = (s: string | null) => s ? new Date(s).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "";

  async function setStage(stage: Stage | null) {
    if (!open) return;
    const before = open.c.stage ?? null;
    setConvs((cs) => cs && cs.map((c) => (c.id === open.c.id ? { ...c, stage, status: stage === "not_interested" && c.status === "active" ? "stopped" : c.status } : c)));
    if (demo) return;
    const { error } = await supabaseBrowser().rpc("set_lead_stage", { cl: open.c.id, stage });
    if (error) { toast(/set_lead_stage|schema cache/i.test(error.message) ? "Lead status is coming soon to your workspace." : error.message); setConvs((cs) => cs && cs.map((c) => (c.id === open.c.id ? { ...c, stage: before } : c))); }
  }

  async function setConv(patch: Partial<Pick<Conv, "note" | "assigned_to" | "snoozed_until">>, done: string) {
    if (!open) return;
    const before = open.c;
    setConvs((cs) => cs && cs.map((c) => (c.id === open.c.id ? { ...c, ...patch } : c)));
    if (demo) { toast(done); return; }
    const { error } = await supabaseBrowser().rpc("set_conversation", { cl: open.c.id,
      set_note: "note" in patch, note: patch.note ?? null, set_assignee: "assigned_to" in patch, assignee: patch.assigned_to ?? null,
      set_snooze: "snoozed_until" in patch, snooze_until: patch.snoozed_until ?? null });
    if (error) { toast(/set_conversation|schema cache/i.test(error.message) ? "Notes, assign and snooze are coming soon to your workspace." : error.message); setConvs((cs) => cs && cs.map((c) => (c.id === before.id ? before : c))); return; }
    toast(done);
  }

  function toggleAlerts() {
    const next = !alerts;
    setAlerts(next);
    toast(next ? "Reply alerts ON." : "Reply alerts OFF.");
    if (next && "Notification" in window && Notification.permission === "default") {
      Notification.requestPermission().catch(() => "denied");
    }
  }

  const personName = (id: string | null | undefined) => { const p = people.find((x) => x.id === id); return p ? (p.id === me ? "you" : p.name || p.email) : ""; };

  // Label shown on a row: your own lead status first, else Kestrel AI's label. Colors = docs/UI_REDESIGN_PLAN.md (Replies).
  const TONE: Record<string, string> = { interested: "ok", won: "ok", meeting: "blue", not_now: "orange", wrong_person: "orange", out_of_office: "orange", not_interested: "red", lost: "red", unsubscribe: "red" };
  const SHORT: Record<string, string> = { meeting: "Meeting" };
  const tagOf = (x: (typeof all)[number]) => { const k = x.c.stage ?? x.label ?? null; return k && k !== "other" ? { k, name: SHORT[k] ?? (stageName(k) || LABEL_NAME[k as Label] || k), tone: TONE[k] ?? "none" } : { k: "", name: "No label", tone: "none" }; };
  const fitOf = (b?: Biz) => !b?.verdict ? "" : `${b.verdict === "Good" ? "Good fit" : b.verdict === "Maybe" ? "Maybe" : "Not a fit"}${typeof b.score === "number" ? ` · ${Math.round(b.score)}` : ""}`;
  const bizLine = (x: (typeof all)[number]) => { const b = x.c.lead_id ? biz[x.c.lead_id] : undefined; const who = x.c.lead_name || x.c.to_email;
    return (b?.name && b.name !== who ? b.name : [b?.category, b?.location].filter(Boolean).join(" · ")) || names.camps[x.c.campaign_id] || ""; };
  const closeMenu = (e: React.MouseEvent) => { const d = (e.target as HTMLElement).closest("details"); if (d && (e.target as HTMLElement).closest("button")) d.open = false; };

  const labelRep = open?.reps.find((x) => x.kind === "reply" && isLabel(x.ai_label)) ?? null;
  const aiLabel = labelRep?.ai_label as Label | undefined;
  const aiStage = aiLabel && STAGES.some(([id]) => id === aiLabel) ? (aiLabel as Stage) : null;

  const MORE: [Filter, string][] = [...(noStage ? [] : STAGES.map(([id, label]) => [id, label] as [Filter, string])), ["replied", "Replied"], ["seen", "Seen"], ["unseen", "Not seen"], ["auto", "Out of office"], ["unsubscribed", "Unsubscribed"], ["bounced", "Bounced"], ...(noPro ? [] : [["mine", "Assigned to me"] as [Filter, string]])];
  const TABS: [Filter, string, React.ReactNode][] = [["answer", "To answer", <Inbox key="i" size={16} strokeWidth={1.5} aria-hidden="true" />], ["all", "All", <List key="l" size={16} strokeWidth={1.5} aria-hidden="true" />], ...(noPro ? [] : [["snoozed", "Snoozed", <Clock key="c" size={16} strokeWidth={1.5} aria-hidden="true" />] as [Filter, string, React.ReactNode]])];
  const moreOn = MORE.find(([id]) => id === filter);
  const filterCount = (moreOn ? 1 : 0) + (camp ? 1 : 0) + (box ? 1 : 0);

  async function markDone(done: boolean) {
    if (!open) return;
    const ids = open.reps.filter((r) => r.kind === "reply").map((r) => r.id);
    setReplies((rs) => rs.map((r) => (ids.includes(r.id) ? { ...r, handled: done } : r)));
    if (demo || !ids.length) return;
    const { error } = await supabaseBrowser().from("mail_replies").update({ handled: done }).in("id", ids);
    if (error) { toast(error.message); load(); }
  }
  const ic = { size: 17, strokeWidth: 1.5, "aria-hidden": true } as const;
  const openBiz = open?.c.lead_id ? biz[open.c.lead_id] : undefined;
  const openTag = open ? tagOf(open) : null;

  return (
    <div className="app-page kpage rp-page">
      <div className="rp-head">
        <div><h1>Replies</h1><p>Every answer to your campaigns. Kestrel AI reads each one and suggests a label.</p></div>
        <button type="button" className={`rp-ib lg${alerts ? " on" : ""}`} aria-pressed={alerts} aria-label="Reply alerts" title={alerts ? "Reply alerts are on (click to turn off)" : "Reply alerts are off (click to turn on)"} onClick={toggleAlerts}><Bell {...ic} /></button>
      </div>
      {convs === null ? <p className="rp-muted">Loading conversations…</p> : (
        <div className={`rp-grid${open ? " has-pick" : ""}`}>
          {/* 1. Conversation list */}
          <section className="rp-pane rp-list" aria-label="Conversations">
            <div className="rp-phead">
              <label className="rp-search"><Search size={16} strokeWidth={1.5} aria-hidden="true" /><input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search" aria-label="Search replies" /></label>
              <details className="kdrop kdrop-right rp-drop">
                <summary className={`rp-ib${moreOn ? " on" : ""}`} aria-label="Filters" title="Filter by lead status or activity"><ListFilter {...ic} /></summary>
                <div className="kmenu" onClick={closeMenu}>
                  {noStage ? null : <p className="kmenu-h">Lead status <Tip text={STAGE_HELP} /></p>}
                  {MORE.slice(0, noStage ? 0 : STAGES.length).map(([id, label]) => <button key={id} type="button" className={filter === id ? "on" : ""} aria-pressed={filter === id} onClick={() => setFilter(filter === id ? "answer" : id)}>{label} <small>{n(id)}</small></button>)}
                  <hr /><p className="kmenu-h">Activity <Tip text={SEEN_HELP} /></p>
                  {MORE.slice(noStage ? 0 : STAGES.length).map(([id, label]) => <button key={id} type="button" className={filter === id ? "on" : ""} aria-pressed={filter === id} onClick={() => setFilter(filter === id ? "answer" : id)}>{label} <small>{n(id)}</small></button>)}
                </div>
              </details>
              <button type="button" className="rp-ib" aria-label="Refresh" title="Refresh" onClick={() => { load(); toast("Refreshed."); }}><RefreshCw {...ic} /></button>
            </div>
            <div className="rp-tabs" role="tablist" aria-label="Which replies">
              {TABS.map(([id, label, icon]) => (
                <button key={id} type="button" role="tab" className={`rp-tab${filter === id ? " on" : ""}`} aria-selected={filter === id} aria-label={`${label}, ${n(id)}`} title={label} onClick={() => setFilter(id)}>{icon}<small>{n(id)}</small></button>
              ))}
              <span className="rp-grow" />
              <details className="kdrop kdrop-right rp-drop">
                <summary className={`rp-ib${camp ? " on" : ""}`} aria-label="Filter by campaign" title={camp ? `Campaign: ${names.camps[camp] ?? ""}` : "Filter by campaign"}><Send {...ic} /></summary>
                <div className="kmenu" onClick={closeMenu}>
                  <p className="kmenu-h">Campaign</p>
                  <button type="button" className={!camp ? "on" : ""} onClick={() => setCamp("")}>All campaigns</button>
                  {Object.entries(names.camps).map(([id, name]) => <button key={id} type="button" className={camp === id ? "on" : ""} onClick={() => setCamp(id)}>{name}</button>)}
                </div>
              </details>
              <details className="kdrop kdrop-right rp-drop">
                <summary className={`rp-ib${box ? " on" : ""}`} aria-label="Filter by email account" title={box ? `Account: ${names.boxes[box] ?? ""}` : "Filter by email account"}><Mail {...ic} /></summary>
                <div className="kmenu" onClick={closeMenu}>
                  <p className="kmenu-h">Email account</p>
                  <button type="button" className={!box ? "on" : ""} onClick={() => setBox("")}>All accounts</button>
                  {Object.entries(names.boxes).map(([id, email]) => <button key={id} type="button" className={box === id ? "on" : ""} onClick={() => setBox(id)}>{email}</button>)}
                </div>
              </details>
            </div>
            {filterCount ? (
              <div className="rp-chips">
                {moreOn ? <button type="button" onClick={() => setFilter("answer")}>{moreOn[1]} ×</button> : null}
                {camp ? <button type="button" onClick={() => setCamp("")}>{names.camps[camp] ?? "Campaign"} ×</button> : null}
                {box ? <button type="button" onClick={() => setBox("")}>{names.boxes[box] ?? "Email account"} ×</button> : null}
              </div>
            ) : null}
            <ul className="rp-convs" aria-label="Conversations">
              {rows.map((x) => {
                const t = tagOf(x), who = x.c.lead_name || x.c.to_email;
                return (
                  <li key={x.c.id}>
                    <div role="button" tabIndex={0} className={`rp-conv t-${t.tone}${pick === x.c.id ? " sel" : ""}${x.waiting ? " unread" : ""}`} aria-current={pick === x.c.id || undefined} onClick={() => choose(x.c.id)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); choose(x.c.id); } }}>
                      <span className="rp-av"><BizAvatar name={who} website={siteOfEmail(x.c.to_email)} size={36} />{x.waiting ? <span className="rp-ud" aria-label="To answer" /> : null}</span>
                      <span className="rp-cbody">
                        <span className="rp-ctop"><span className="rp-cname">{who}</span>
                          <span className={`rp-rs${x.opens ? " seen" : ""}`} title={x.opens ? "Your email was opened" : "Sent, not opened yet"}>{x.opens ? <CheckCheck size={14} strokeWidth={1.8} aria-hidden="true" /> : <Check size={14} strokeWidth={1.8} aria-hidden="true" />}</span>
                          <span className="rp-ctime">{ago(x.last)}</span></span>
                        <span className="rp-cline"><span className="rp-cbiz">{bizLine(x)}</span><span className="rp-clab"><i aria-hidden="true" />{t.name}</span></span>
                        <span className="rp-csnip">{x.snoozed ? "Snoozed · " : ""}{x.preview || "Message sent"}</span>
                      </span>
                    </div>
                  </li>
                );
              })}
              {!rows.length ? <li className="rp-empty">{all.length ? "No matching conversations." : "No conversations yet. They appear as soon as a campaign sends an email."}</li> : null}
            </ul>
          </section>

          {/* 2. Conversation */}
          <section className="rp-pane rp-thread" aria-label="Conversation">
            {open ? (
              <>
                <header className="rp-th">
                  <button type="button" className="rp-ib rp-back" aria-label="Back to the list" title="Back" onClick={() => setPick("")}><ChevronLeft size={17} strokeWidth={1.5} aria-hidden="true" /></button>
                  <BizAvatar name={open.c.lead_name || open.c.to_email} website={siteOfEmail(open.c.to_email)} size={40} />
                  <div className="rp-thn"><div className="rp-tn">{open.c.lead_name || open.c.to_email}</div><a className="rp-ts" href={`mailto:${open.c.to_email}`}>{open.c.to_email}</a></div>
                  <div className="rp-ta">
                    <button type="button" className={`rp-ib${open.waiting ? "" : " on"}`} disabled={!editable || !answerable} aria-label={open.waiting ? "Mark done" : "Mark as to answer"} title={open.waiting ? "Mark done" : "Done. Click to put it back in To answer"} onClick={() => markDone(open.waiting)}><CircleCheck {...ic} /></button>
                    {noPro ? null : (
                      <details className="kdrop kdrop-right rp-drop">
                        <summary className={`rp-ib${open.snoozed ? " on" : ""}`} aria-label="Snooze" title={open.snoozed ? "Snoozed" : "Snooze"}><Clock {...ic} /></summary>
                        <div className="kmenu" onClick={closeMenu}>
                          <p className="kmenu-h">Snooze</p>
                          {SNOOZES.map(([name, at]) => <button key={name} type="button" disabled={!editable} onClick={() => { const t = at(); setConv({ snoozed_until: t.toISOString() }, `Snoozed until ${t.toLocaleString(undefined, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}.`); }}>{name}</button>)}
                          {open.snoozed ? <><hr /><button type="button" disabled={!editable} onClick={() => setConv({ snoozed_until: null }, "Back in To answer.")}>Stop snoozing</button></> : null}
                        </div>
                      </details>
                    )}
                    <details className="kdrop kdrop-right rp-drop">
                      <summary className="rp-ib" aria-label="More options" title="More options"><MoreHorizontal {...ic} /></summary>
                      <div className="kmenu" onClick={closeMenu}>
                        <button type="button" disabled={!answerable} onClick={() => kitBox.current?.focus()}><Reply size={15} strokeWidth={1.5} aria-hidden="true" /> Reply</button>
                        <button type="button" onClick={() => { navigator.clipboard?.writeText(open.c.to_email); toast(`Copied ${open.c.to_email}`); }}>Copy email address</button>
                      </div>
                    </details>
                  </div>
                </header>

                {labelRep && !noPro && aiLabel ? (
                  <div className="rp-ai">
                    <span className="rp-aib"><Sparkles size={14} strokeWidth={1.5} aria-hidden="true" />Kestrel AI</span>
                    <span className="rp-ait">{aiStage && open.c.stage === aiStage ? "Labelled" : "Suggests"} <b>{LABEL_NAME[aiLabel]}</b>{labelRep.ai_reason ? `: ${labelRep.ai_reason}` : ""}</span>
                    {aiStage && open.c.stage !== aiStage && !noStage ? <button type="button" className="rp-btn" disabled={!editable} onClick={() => setStage(aiStage)}>Use label</button> : null}
                  </div>
                ) : null}

                <div className="rp-scroll">
                  <ReplyThread convId={open.c.id} steps={open.c.steps ?? []} who={open.c.lead_name || open.c.to_email} firstSent={open.c.first_sent_at} demo={demo} version={nowMs}
                    demoReplies={demo ? open.reps.map((r) => ({ kind: r.kind, snippet: r.snippet, received_at: r.received_at })) : undefined} />
                  {(() => {
                    const files = open.reps.flatMap((r) => r.attachments ?? []);
                    if (!files.length) return null;
                    return (
                      <div className="rp-files"><span>Attachments ({files.length})</span>
                        {files.map((att, idx) => <a key={idx} className="rp-file" href={att.url || undefined} target="_blank" rel="noreferrer"><b>{att.name}</b><small>{att.size ?? ""}</small></a>)}
                      </div>
                    );
                  })()}
                </div>

                {answerable ? (
                  <ReplyBox key={answerable.id} replyId={answerable.id} name={open.c.lead_name || open.c.to_email} email={open.c.to_email}
                    subject={names.camps[open.c.campaign_id] ?? "Collaboration Opportunity"} demo={demo} editable={editable} manage={manage} booking={booking} boxRef={kitBox} toast={toast}
                    onSent={(days) => {
                      if (days) { const t = new Date(Date.now() + days * 86400000); setConv({ snoozed_until: t.toISOString() }, `Sent. Back in To answer on ${t.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" })}.`); }
                      load();
                    }} />
                ) : <p className="rp-muted rp-noreply">You can answer here once they reply.</p>}
              </>
            ) : (
              <div className="rp-empty-pane"><Inbox size={22} strokeWidth={1.5} aria-hidden="true" /><p>Pick a conversation to read it and answer.</p></div>
            )}
          </section>

          {/* 3. Lead details */}
          <aside className="rp-pane rp-info" aria-label="Lead details">
            {open ? (
              <>
                <div className="rp-ih">
                  <BizAvatar name={open.c.lead_name || open.c.to_email} website={siteOfEmail(open.c.to_email)} size={44} />
                  <div className="rp-thn"><div className="rp-tn">{open.c.lead_name || open.c.to_email}</div><div className="rp-ts">{bizLine(open) || open.c.to_email}</div></div>
                </div>
                <div className="rp-scroll">
                  {noStage ? null : (
                    <div className="rp-ib2">
                      <div className="rp-il">Lead status</div>
                      <div className="rp-sts" role="group" aria-label="Lead status">
                        {STAGES.map(([id, label]) => <button key={id} type="button" className={`rp-st${open.c.stage === id ? " on" : ""}`} aria-pressed={open.c.stage === id} disabled={!editable} onClick={() => setStage(open.c.stage === id ? null : id)}>{SHORT[id] ?? label}</button>)}
                      </div>
                      <p className="rp-hint">Not interested also stops any follow-ups still planned.</p>
                    </div>
                  )}
                  <div className="rp-ib2">
                    <div className="rp-kv"><Send size={15} strokeWidth={1.5} aria-hidden="true" /><span className="rp-kl">Campaign</span><span className="rp-trunc">{names.camps[open.c.campaign_id] ?? "—"}</span></div>
                    <div className="rp-kv"><Mail size={15} strokeWidth={1.5} aria-hidden="true" /><span className="rp-kl">Account</span><span className="rp-trunc">{(open.c.mailbox_id && names.boxes[open.c.mailbox_id]) || "—"}</span></div>
                    {noPro ? null : (
                      <div className="rp-kv"><UserRound size={15} strokeWidth={1.5} aria-hidden="true" /><span className="rp-kl">Assigned</span>
                        <select className="rp-sel" value={open.c.assigned_to ?? ""} disabled={!editable} aria-label="Assigned to" onChange={(e) => setConv({ assigned_to: e.target.value || null }, e.target.value ? `Assigned to ${personName(e.target.value)}.` : "Nobody is assigned now.")}>
                          <option value="">Nobody</option>
                          {people.map((p) => <option key={p.id} value={p.id}>{p.id === me ? "You" : p.name || p.email}</option>)}
                        </select></div>
                    )}
                    {fitOf(openBiz) ? <div className="rp-kv"><Check size={15} strokeWidth={1.5} aria-hidden="true" /><span className="rp-kl">Fit</span><span>{fitOf(openBiz)}</span></div> : null}
                    {openTag ? <div className="rp-kv"><span className={`rp-dot t-${openTag.tone}`} aria-hidden="true" /><span className="rp-kl">Label</span><span>{openTag.name}</span></div> : null}
                  </div>
                  <div className="rp-ib2">
                    <div className="rp-il">Activity</div>
                    <div className="rp-kv"><Send size={15} strokeWidth={1.5} aria-hidden="true" /><span className="rp-kl">First sent</span><span>{open.c.first_sent_at ? when(open.c.first_sent_at) : "—"}</span></div>
                    <div className="rp-kv" title={SEEN_HELP}><Eye size={15} strokeWidth={1.5} aria-hidden="true" /><span className="rp-kl">Opened</span><span>{open.opens ? `${open.opens} ${open.opens === 1 ? "time (estimate)" : "times (estimate)"}` : "Not yet"}</span></div>
                    <div className="rp-kv"><Inbox size={15} strokeWidth={1.5} aria-hidden="true" /><span className="rp-kl">Replied</span><span>{open.reps.find((r) => r.kind === "reply")?.received_at ? when(open.reps.find((r) => r.kind === "reply")!.received_at) : "Not yet"}</span></div>
                  </div>
                  {noPro ? null : (
                    <div className="rp-ib2">
                      <div className="rp-il">Note for your team</div>
                      <textarea rows={3} value={note ?? open.c.note ?? ""} maxLength={2000} disabled={!editable} onChange={(e) => setNote(e.target.value)} aria-label="Note for your team" placeholder="Only your team sees notes." />
                      {note !== null && note !== (open.c.note ?? "") ? <button type="button" className="rp-btn" onClick={() => { setConv({ note: note.trim() || null }, note.trim() ? "Note saved." : "Note removed."); setNote(null); }}>Save note</button> : null}
                    </div>
                  )}
                </div>
              </>
            ) : <p className="rp-muted">Lead details show here.</p>}
          </aside>
        </div>
      )}
    </div>
  );
}
