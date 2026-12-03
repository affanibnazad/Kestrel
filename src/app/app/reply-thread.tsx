"use client";

import { useEffect, useState } from "react";
import { CheckCheck, Check } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";

// Replies (U3, locked reference docs/ui-reference/replies.html): one conversation as chat bubbles.
// Your emails = blue bubbles on the right, their answers = gray bubbles on the left, details under each bubble.
// Real data only: the campaign steps that were sent, your answers, and their replies for THIS conversation.
type Step = { day?: number; subject?: string; body?: string };
type Ev = { step: number | null; kind: string; at: string; detail: string | null };
type Rep = { kind: string; subject: string | null; snippet: string | null; body?: string | null; received_at: string | null };
type Item = { key: string; out: boolean; at: string; text: string; meta: string; opens?: number };

const KIND: Record<string, string> = { remove: "Asked to be removed", bounce: "Bounced", auto: "Out of office" };
const day = (s: string) => {
  const d = new Date(s), now = new Date();
  const t = d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
  if (d.toDateString() === now.toDateString()) return `Today ${t}`;
  return d.toLocaleDateString(undefined, { day: "numeric", month: "short" }) + ` ${t}`;
};

export default function ReplyThread({ convId, steps, who, firstSent, demo, demoReplies, version }: {
  convId: string; steps: Step[]; who: string; firstSent: string | null; demo: boolean; version: number;
  demoReplies?: { kind: string; snippet?: string | null; received_at: string | null }[];
}) {
  const [data, setData] = useState<{ id: string; ev: Ev[]; rp: Rep[]; next: string | null } | null>(null);

  useEffect(() => {
    let live = true;
    if (demo) return;
    const sb = supabaseBrowser();
    Promise.all([
      sb.from("mail_events").select("step,kind,at,detail").eq("campaign_lead_id", convId).in("kind", ["sent", "opened"]).order("at"),
      sb.from("mail_replies").select("kind,subject,snippet,body,received_at").eq("campaign_lead_id", convId).order("received_at"),
      sb.from("campaign_leads").select("status,next_at").eq("id", convId).maybeSingle(),
    ]).then(([e, r, c]) => {
      if (!live) return;
      const cl = c.data as { status?: string; next_at?: string | null } | null;
      setData({ id: convId, ev: (e.data as Ev[] | null) ?? [], rp: (r.data as Rep[] | null) ?? [], next: cl?.status === "active" ? cl.next_at ?? null : null });
    });
    return () => { live = false; };
  }, [convId, demo, version]);

  const first = (who || "").split(/[\s@]/)[0] || "They";
  let items: Item[] = [];
  let next: string | null = null;
  if (demo) {
    const s0 = steps[0];
    if (s0?.body) items.push({ key: "s0", out: true, at: "", text: s0.body, meta: "Step 1" });
    (demoReplies ?? []).forEach((r, i) => { if (r.snippet) items.push({ key: `r${i}`, out: false, at: r.received_at ?? "", text: r.snippet, meta: `${first} · ${r.received_at ? day(r.received_at) : ""}` }); });
  } else if (data && data.id === convId) {
    const opens = (i: number | null) => data.ev.filter((e) => e.kind === "opened" && e.step === i).length;
    data.ev.filter((e) => e.kind === "sent").forEach((e, i) => {
      if (e.step === null) items.push({ key: `a${i}`, out: true, at: e.at, text: (e.detail ?? "").replace(/^Answer: /, ""), meta: `${day(e.at)} · Your answer` });
      else items.push({ key: `s${i}`, out: true, at: e.at, text: steps[e.step]?.body ?? "", meta: `${day(e.at)} · Step ${e.step + 1}`, opens: opens(e.step) });
    });
    // Older conversations have no "sent" record for the first email: its send time is kept on the conversation itself.
    if (firstSent && steps[0]?.body && !data.ev.some((e) => e.kind === "sent" && e.step === 0))
      items.push({ key: "s0", out: true, at: firstSent, text: steps[0].body, meta: `${day(firstSent)} · Step 1`, opens: opens(0) });
    data.rp.forEach((r, i) => items.push({ key: `r${i}`, out: false, at: r.received_at ?? "", text: r.body || r.snippet || r.subject || "", meta: `${KIND[r.kind] ? `${KIND[r.kind]} · ` : `${first} · `}${r.received_at ? day(r.received_at) : ""}` }));
    items = items.sort((a, b) => a.at.localeCompare(b.at));
    next = data.next;
  }

  if (!demo && (!data || data.id !== convId)) return <p className="rp-muted">Loading the conversation…</p>;
  if (!items.length) return <p className="rp-muted">No emails in this conversation yet.</p>;

  return (
    <div className="rp-msgs">
      {items.map((m) => (
        <div key={m.key} className={`rp-mwrap ${m.out ? "out" : "in"}`}>
          <div className={`rp-msg ${m.out ? "out" : "in"}`}>{m.text ? m.text.trim() : <em>(no text)</em>}</div>
          <div className="rp-mfoot">
            <span>{m.meta}</span>
            {m.out && m.opens ? <span className="rp-mchip" title="Opens are estimates"><CheckCheck size={14} strokeWidth={1.8} aria-hidden="true" />Opened {m.opens}×</span> : null}
            {m.out && m.opens === 0 ? <span className="rp-mchip quiet" title="Sent, not opened yet (or tracking is off)"><Check size={14} strokeWidth={1.8} aria-hidden="true" />Sent</span> : null}
          </div>
        </div>
      ))}
      {next ? <p className="rp-muted rp-next">Next email planned {day(next)}.</p> : null}
    </div>
  );
}
