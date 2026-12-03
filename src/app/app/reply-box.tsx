"use client";

import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { Line } from "@/components/ui";
import { Bold, CalendarDays, Clock, Paperclip, Send, ShieldCheck, Smile, Sparkles, Trash2 } from "lucide-react";
import { askText } from "@/components/dialog";
import { ATTACH_MAX_FILES, attachmentProblem, parseEmails, replyBodyHtml, type ReplyAlign, type ReplySize } from "@/lib/reply-format";
import { editorToMarks } from "./reply-editor";

// Replies composer (U3, locked reference docs/ui-reference/replies.html): "To …" line with Cc / Bcc, the editor,
// one row of round icon tools (formatting, attach, emoji, booking link, discard), Draft (Kestrel AI) and Spam check,
// then Send later (clock) and the main Send button. Formatting tools open in their own row when asked.
type File64 = { name: string; type: string; size: number; data: string };
type Idea = { title: string; text: string };
const EMOJI = ["🙂", "😊", "👍", "🙏", "🎉", "👋", "✅", "📅", "🎬", "💡", "🚀", "🤝"];
const DEMO_IDEAS: Idea[] = [
  { title: "Share examples", text: "Hi, thanks for coming back to me!\n\nHere are two short reels we cut for similar brands:\n- Launch teaser (30 s)\n- Product walkthrough (60 s)\n\nWould a 15-minute call this week help? Pick a time here: https://cal.com/example/15min" },
  { title: "Book a call", text: "Hi, great to hear from you.\n\nHappy to show you a few examples live and hear what you have coming up. Does Thursday or Friday afternoon suit you for 15 minutes? https://cal.com/example/15min" },
  { title: "Ask a question", text: "Hi, thanks for the reply!\n\nBefore I send examples: which launches are you planning next, and roughly how many videos do you usually need for each one?" },
];

const DEMO_REPLY = "Hello Guys 😊\n\nThank you for reaching out and sharing this exciting opportunity! I've reviewed the attached document, and the project scope aligns well with our current objectives. I'd love to discuss this further and explore how we can collaborate effectively. Let me know your availability this week for a call or meeting.";

function Svg({ d }: { d: string }) {
  return <svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>;
}
const ALIGN_ICON: Record<ReplyAlign, string> = {
  left: "M3 5h14M3 9h9M3 13h14M3 17h9", center: "M3 5h14M5.5 9h9M3 13h14M5.5 17h9",
  right: "M3 5h14M8 9h9M3 13h14M8 17h9", justify: "M3 5h14M3 9h14M3 13h14M3 17h14",
};

function Tool({ label, on = false, disabled, onClick, children }: { label: string; on?: boolean; disabled: boolean; onClick: () => void; children: React.ReactNode }) {
  return <button type="button" className={`kc-tool${on ? " on" : ""}`} aria-label={label} title={label} aria-pressed={on || undefined} disabled={disabled}
    onMouseDown={(e) => e.preventDefault()} onClick={onClick}>{children}</button>;
}

export default function ReplyBox({ replyId, name, email = "", subject = "", demo, editable, manage, booking, boxRef, toast, onSent }: {
  replyId: string; name: string; email?: string; subject?: string; demo: boolean; editable: boolean; manage: boolean; booking: string;
  boxRef: RefObject<HTMLDivElement | null>; toast: (t: string) => void; onSent: (snoozeDays: number) => void;
}) {
  const [more, setMore] = useState(false);
  const [fmt, setFmt] = useState(false);
  const [text, setText] = useState(demo ? DEMO_REPLY : "");
  const [recipient, setRecipient] = useState(email || name);
  const [isEditingTo, setIsEditingTo] = useState(false);
  const [currSubject, setCurrSubject] = useState(subject ? (subject.startsWith("Re:") ? subject : `Re: ${subject}`) : "Re: Follow up");
  const [cc, setCc] = useState<string | null>(null);
  const [bcc, setBcc] = useState<string | null>(null);
  const [size, setSize] = useState<ReplySize>("normal");
  const [align, setAlign] = useState<ReplyAlign>("left");
  const [files, setFiles] = useState<File64[]>([]);
  const [busy, setBusy] = useState(false);
  const [ideas, setIdeas] = useState<Idea[] | null>(null);
  const [thinking, setThinking] = useState(false);
  
  type Planned = { id: string; send_at: string; status: string; error: string | null; preview: string };
  const [planned, setPlanned] = useState<Planned[]>([]);
  const [pickAt, setPickAt] = useState("");
  const loadPlanned = useCallback(async () => {
    if (demo) return;
    const { data, error } = await supabaseBrowser().from("scheduled_answers").select("id,send_at,status,error,preview").eq("reply_id", replyId)
      .in("status", ["waiting", "sending", "failed"]).order("send_at", { ascending: false }).limit(3);
    if (!error) setPlanned((data ?? []) as Planned[]);
  }, [demo, replyId]);
  useEffect(() => { Promise.resolve().then(loadPlanned); }, [loadPlanned]);
  useEffect(() => {
    if (demo && boxRef.current && !boxRef.current.innerHTML) {
      boxRef.current.innerHTML = replyBodyHtml(DEMO_REPLY);
    }
  }, [demo, boxRef]);
  const fileIn = useRef<HTMLInputElement>(null);
  const imageIn = useRef<HTMLInputElement>(null);
  const can = editable && manage;

  const saved = useRef<Range | null>(null);
  const sync = () => { const el = boxRef.current; if (el) setText(editorToMarks(el)); };
  const remember = () => { const s = window.getSelection(); const el = boxRef.current; if (s && s.rangeCount && el && el.contains(s.anchorNode)) saved.current = s.getRangeAt(0).cloneRange(); };
  const restore = () => {
    const el = boxRef.current; if (!el) return;
    if (document.activeElement === el) return;
    el.focus();
    const s = window.getSelection();
    if (s && saved.current && el.contains(saved.current.startContainer)) { s.removeAllRanges(); s.addRange(saved.current); }
  };
  const cmd = (name: string, value?: string) => { restore(); document.execCommand(name, false, value); remember(); sync(); };
  const setEditor = useCallback((t: string) => {
    const el = boxRef.current;
    if (el) el.innerHTML = t ? replyBodyHtml(t) : "";
    setText(t); saved.current = null;
  }, [boxRef]);
  const insert = (s: string) => cmd("insertText", s);
  const list = (kind: "ul" | "ol") => cmd(kind === "ul" ? "insertUnorderedList" : "insertOrderedList");
  async function link() {
    remember();
    const sel = saved.current && !saved.current.collapsed ? saved.current.toString() : "";
    const url = await askText("Link address", "https://", { ok: "Add link", placeholder: "https://…" });
    if (!url) return;
    if (!/^https?:\/\/\S+$/.test(url.trim())) { toast("Type a full link that starts with https://"); return; }
    if (sel) cmd("createLink", url.trim()); else insert(url.trim());
  }
  async function addFiles(list: FileList | null) {
    if (!list?.length) return;
    const picked = [...files, ...[...list].map((f) => ({ name: f.name, type: f.type, size: f.size, data: "" }))];
    const problem = attachmentProblem(picked);
    if (problem) { toast(problem); return; }
    const read = await Promise.all([...list].map((f) => new Promise<File64>((ok) => {
      const r = new FileReader(); r.onload = () => ok({ name: f.name, type: f.type || "application/octet-stream", size: f.size, data: String(r.result).split(",")[1] ?? "" }); r.readAsDataURL(f);
    })));
    setFiles((fs) => [...fs, ...read].slice(0, ATTACH_MAX_FILES));
  }
  async function suggest() {
    setThinking(true);
    if (demo) { await new Promise((r) => setTimeout(r, 400)); setIdeas(DEMO_IDEAS); setThinking(false); return; }
    const r = await fetch("/api/mail/suggest", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ reply: replyId }) })
      .then((x) => x.json()).catch(() => ({ error: "No connection." })) as { options?: Idea[]; error?: string };
    setThinking(false);
    if (r.error || !r.options) { toast(r.error || "No suggestions this time."); return; }
    setIdeas(r.options);
  }
  async function send(snoozeDays = 0) {
    const ccL = parseEmails(cc ?? ""), bccL = parseEmails(bcc ?? "");
    if (ccL.bad.length || bccL.bad.length) { toast(`Check these addresses: ${[...ccL.bad, ...bccL.bad].slice(0, 3).join(", ")}`); return; }
    if (demo) {
      toast(recipient ? `Sent to ${recipient} (demo).` : "Sent message.");
      setEditor(""); setFiles([]); setIdeas(null);
      onSent(snoozeDays);
      return;
    }
    setBusy(true);
    const r = await fetch("/api/mail/reply", { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ reply: replyId, text, subject: currSubject, to_email: recipient, cc: cc ?? "", bcc: bcc ?? "", size, align, files: files.map(({ name, type, data }) => ({ name, type, data })) }) })
      .then((x) => x.json()).catch(() => ({ error: "No connection." })) as { sent?: boolean; to?: string; error?: string };
    setBusy(false);
    if (r.error) { toast(r.error); return; }
    toast(`Sent to ${r.to || recipient}, in the same email thread.`);
    setEditor(""); setFiles([]); setIdeas(null);
    onSent(snoozeDays);
  }

  const sendLater = useCallback(async (at: Date) => {
    const ccL = parseEmails(cc ?? ""), bccL = parseEmails(bcc ?? "");
    if (ccL.bad.length || bccL.bad.length) { toast(`Check these addresses: ${[...ccL.bad, ...bccL.bad].slice(0, 3).join(", ")}`); return; }
    if (at.getTime() < Date.now() + 60_000) { toast("Pick a time at least a minute from now."); return; }
    const when = at.toLocaleString(undefined, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
    if (demo) { setPlanned([{ id: "demo", send_at: at.toISOString(), status: "waiting", error: null, preview: text.slice(0, 140) }]); setEditor(""); toast(`Scheduled for ${when} (example).`); return; }
    setBusy(true);
    const r = await fetch("/api/mail/schedule", { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ reply: replyId, sendAt: at.toISOString(), text, subject: currSubject, to_email: recipient, cc: cc ?? "", bcc: bcc ?? "", size, align, files: files.map(({ name, type, data }) => ({ name, type, data })) }) })
      .then((x) => x.json()).catch(() => ({ error: "No connection." })) as { scheduled?: string; error?: string };
    setBusy(false);
    if (r.error) { toast(r.error); return; }
    toast(`Scheduled for ${when}. Kestrel sends it then, in the same email thread.`);
    setEditor(""); setFiles([]); setIdeas(null); setPickAt("");
    loadPlanned();
  }, [cc, bcc, demo, text, replyId, currSubject, recipient, size, align, files, toast, loadPlanned, setEditor]);
  async function cancelPlanned(id: string) {
    if (demo) { setPlanned([]); return; }
    const r = await fetch("/api/mail/schedule", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ cancel: id }) })
      .then((x) => x.json()).catch(() => ({ error: "No connection." })) as { error?: string };
    toast(r.error ?? "Scheduled answer cancelled.");
    loadPlanned();
  }
  const at9 = (days: number, weekday?: number) => { const d = new Date(); d.setHours(9, 0, 0, 0);
    if (weekday !== undefined) { d.setDate(d.getDate() + (((weekday - d.getDay() + 7) % 7) || 7)); } else d.setDate(d.getDate() + days); return d; };

  const ic = { size: 17, strokeWidth: 1.5, "aria-hidden": true } as const;
  const cannotSend = busy || text.trim().length < 2 || !can;

  return (
    <div className="kcomp rp-comp">
      {planned.map((p) => (
        <div key={p.id} className={`kc-planned${p.status === "failed" ? " bad" : ""}`} role="status">
          <Line name="clock" />
          <span>{p.status === "failed" ? <>Not sent: {p.error || "it could not be sent"}</> : <>Scheduled for <b>{new Date(p.send_at).toLocaleString(undefined, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</b>{p.preview ? <small>“{p.preview}”</small> : null}</>}</span>
          {p.status === "waiting" && can ? <button type="button" className="kc-link" onClick={() => cancelPlanned(p.id)}>Cancel</button> : null}
        </div>
      ))}

      <div className="rp-cmeta">
        {isEditingTo ? (
          <label className="rp-cline"><span>To</span><input type="email" value={recipient} onChange={(e) => setRecipient(e.target.value)} onBlur={() => { if (recipient.trim()) setIsEditingTo(false); }} placeholder="name@company.com" aria-label="Recipient email" autoFocus /></label>
        ) : (
          <button type="button" className="rp-to" title="Change who gets this answer" disabled={!can} onClick={() => setIsEditingTo(true)}>To {recipient}</button>
        )}
        <button type="button" className="rp-link" aria-expanded={more} disabled={!can} onClick={() => { const on = !more; setMore(on); setCc(on ? cc ?? "" : cc?.trim() ? cc : null); setBcc(on ? bcc ?? "" : bcc?.trim() ? bcc : null); }}>Cc / Bcc</button>
      </div>
      {more ? (
        <div className="rp-clines">
          <label className="rp-cline"><span>Cc</span><input value={cc ?? ""} onChange={(e) => setCc(e.target.value)} placeholder="name@company.com, …" aria-label="Cc" /></label>
          <label className="rp-cline"><span>Bcc</span><input value={bcc ?? ""} onChange={(e) => setBcc(e.target.value)} placeholder="name@company.com, …" aria-label="Bcc" /></label>
          <label className="rp-cline"><span>Subject</span><input value={currSubject} onChange={(e) => setCurrSubject(e.target.value)} aria-label="Subject" /></label>
        </div>
      ) : null}

      {fmt ? (
        <div className="kcomp-tools rp-fmt" role="toolbar" aria-label="Formatting">
          <label className="kc-size" title="Text size"><span aria-hidden="true">A</span>
            <select value={size} onChange={(e) => setSize(e.target.value as ReplySize)} aria-label="Text size" disabled={!can}><option value="small">Small</option><option value="normal">Normal</option><option value="large">Large</option></select></label>
          <Tool label="Bold" disabled={!can} onClick={() => cmd("bold")}><b>B</b></Tool>
          <Tool label="Italic" disabled={!can} onClick={() => cmd("italic")}><em>I</em></Tool>
          <Tool label="Underline" disabled={!can} onClick={() => cmd("underline")}><u>U</u></Tool>
          <Tool label="Link" disabled={!can} onClick={link}><Line name="link" /></Tool>
          <Tool label="Bulleted list" disabled={!can} onClick={() => list("ul")}><Svg d="M7 5h10M7 10h10M7 15h10M3.5 5h.01M3.5 10h.01M3.5 15h.01" /></Tool>
          <Tool label="Numbered list" disabled={!can} onClick={() => list("ol")}><Svg d="M8 5h9M8 10h9M8 15h9M3 4l1-.5V7M3 9.5c.5-.7 2-.7 2 .3 0 .8-2 1.7-2 2.7h2M3 14h2l-1 1.2c.8 0 1.2.4 1.2 1s-.6 1.1-1.2 1.1c-.5 0-.9-.2-1.1-.5" /></Tool>
          {(["left", "center", "right", "justify"] as ReplyAlign[]).map((a) => <Tool key={a} label={`Align ${a}`} on={align === a} disabled={!can} onClick={() => setAlign(a)}><Svg d={ALIGN_ICON[a]} /></Tool>)}
          <Tool label="Attach an image" disabled={!can} onClick={() => imageIn.current?.click()}><Svg d="M3 4h14v12H3zM3 13l4-4 3 3 2-2 5 5M13 7.5h.01" /></Tool>
        </div>
      ) : null}

      {ideas ? (
        <div className="kc-ideas" aria-label="Kestrel AI drafts">
          {ideas.map((o, i) => (
            <button key={i} type="button" className="kc-idea" onClick={() => { setEditor(o.text); setIdeas(null); requestAnimationFrame(() => boxRef.current?.focus()); }}>
              <b>{o.title || `Option ${i + 1}`}</b><span>{o.text}</span><em>Use this</em></button>
          ))}
          <button type="button" className="link-btn kc-ideas-x" onClick={() => setIdeas(null)}>Close</button>
        </div>
      ) : null}

      <div ref={boxRef} className="kc-editor rp-editor" contentEditable={can} suppressContentEditableWarning role="textbox" aria-multiline="true" aria-label="Your answer"
        aria-disabled={!can || undefined} data-placeholder="Write your answer" data-empty={text.trim() ? undefined : "true"}
        onInput={sync} onKeyUp={remember} onMouseUp={remember} onBlur={remember}
        onPaste={(e) => { e.preventDefault(); document.execCommand("insertText", false, e.clipboardData.getData("text/plain")); sync(); }}
        onDrop={(e) => e.preventDefault()}
        style={{ textAlign: align, fontSize: size === "small" ? 13 : size === "large" ? 18 : 14 }} />

      {files.length ? <ul className="kc-files">{files.map((f, i) => (
        <li key={i}><span className="kc-file-ic"><Line name="doc" /></span><span><b>{f.name}</b><small>{f.size < 1048576 ? `${Math.max(1, Math.round(f.size / 1024))} KB` : `${(f.size / 1048576).toFixed(1)} MB`}</small></span>
          <button type="button" aria-label={`Remove ${f.name}`} onClick={() => setFiles((fs) => fs.filter((_, j) => j !== i))}>×</button></li>))}</ul> : null}
      <input ref={fileIn} type="file" multiple hidden onChange={(e) => { addFiles(e.target.files); e.target.value = ""; }} />
      <input ref={imageIn} type="file" accept="image/*" hidden onChange={(e) => { addFiles(e.target.files); e.target.value = ""; }} />

      <div className="rp-cbar">
        <div className="rp-ctools">
          <button type="button" className={`rp-ib${fmt ? " on" : ""}`} aria-pressed={fmt} aria-label="Formatting" title="Formatting" disabled={!can} onClick={() => setFmt(!fmt)}><Bold {...ic} /></button>
          <button type="button" className="rp-ib" aria-label="Attach files" title="Attach files (up to 3, 3 MB in all)" disabled={!can} onClick={() => fileIn.current?.click()}><Paperclip {...ic} /></button>
          <details className="kdrop kc-emoji rp-drop">
            <summary className="rp-ib" aria-label="Emoji" title="Emoji"><Smile {...ic} /></summary>
            <div className="kmenu kc-emoji-grid">{EMOJI.map((e) => <button key={e} type="button" onClick={(ev) => { insert(e); (ev.currentTarget.closest("details") as HTMLDetailsElement).open = false; }}>{e}</button>)}</div>
          </details>
          {booking && can ? <button type="button" className="rp-ib" aria-label="Add your booking link" title="Add your booking link" disabled={text.includes(booking)} onClick={() => insert(`${text.trim() ? "\n\n" : ""}Pick a time that suits you: ${booking}`)}><CalendarDays {...ic} /></button> : null}
          {text ? <button type="button" className="rp-ib" aria-label="Discard draft" title="Discard draft" disabled={!can} onClick={() => setEditor("")}><Trash2 {...ic} /></button> : null}
          <button type="button" className="rp-btn" disabled={!can || thinking} onClick={suggest}><Sparkles size={15} strokeWidth={1.5} aria-hidden="true" />{thinking ? "Writing…" : "Draft"}</button>
          {can ? <button type="button" className="rp-btn" onClick={() => window.dispatchEvent(new CustomEvent("kestrel-spam-check", { detail: { subject: currSubject, body: text, mode: "reply" } }))}><ShieldCheck size={15} strokeWidth={1.5} aria-hidden="true" />Spam check</button> : null}
        </div>
        <div className="rp-csend">
          <details className="kdrop kdrop-right rp-drop rp-later">
            <summary className="rp-ib" aria-label="Send later" title="Send later"><Clock {...ic} /></summary>
            <div className="kmenu" onClick={(e) => { if ((e.target as HTMLElement).tagName === "BUTTON" && !(e.target as HTMLElement).closest(".kc-pick")) (e.currentTarget.closest("details") as HTMLDetailsElement).open = false; }}>
              <p className="kmenu-h">Send later</p>
              <button type="button" disabled={cannotSend} onClick={() => sendLater(at9(1))}>Tomorrow, 9:00</button>
              <button type="button" disabled={cannotSend} onClick={() => sendLater(at9(0, 1))}>Monday, 9:00</button>
              <div className="kc-pick" onClick={(e) => e.stopPropagation()}>
                <input type="datetime-local" aria-label="Day and time to send" value={pickAt} onChange={(e) => setPickAt(e.target.value)} disabled={!can} />
                <button type="button" disabled={busy || !pickAt || text.trim().length < 2 || !can} onClick={() => sendLater(new Date(pickAt))}>Schedule</button>
              </div>
              <hr />
              <p className="kmenu-h">Send now, then snooze</p>
              <button type="button" disabled={cannotSend} onClick={() => send(3)}>Send, back in 3 days</button>
              <button type="button" disabled={cannotSend} onClick={() => send(7)}>Send, back in a week</button>
            </div>
          </details>
          <button type="button" className="rp-btn primary" disabled={cannotSend} onClick={() => send(0)}><Send size={15} strokeWidth={1.5} aria-hidden="true" />{busy ? "Sending…" : "Send"}</button>
        </div>
      </div>
    </div>
  );
}
