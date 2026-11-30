"use client";

// Kestrel AI → Conversations (Phase 3): every saved conversation, wherever it was asked (this page, Lead Brain, a lead,
// a campaign, a reply), newest first, on every device. Open one to read it or carry on where it stopped.
import { useEffect, useState } from "react";
import { Line } from "@/components/ui";
import { askConfirm } from "@/components/dialog";
import { ASSISTANT_PAGES } from "@/lib/assistant";
import { deleteThread, listThreads, type ThreadRow } from "@/lib/ai-threads";
import AiChat from "./assistant-chat";

const ago = (iso: string) => new Date(iso).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

// Where a conversation was asked, in words.
function placeName(key: string): string {
  if (key === "main") return "Kestrel AI";
  if (key === "lead-brain") return "Lead Brain";
  if (key.startsWith("lead:")) return "A lead";
  if (key.startsWith("campaign:")) return "A campaign";
  if (key.startsWith("reply:")) return "A reply";
  if (key.startsWith("page:")) { const v = key.slice(5); return ASSISTANT_PAGES[v] ?? (v.startsWith("list:") ? "Lead list" : "A page"); }
  return "Kestrel AI";
}

export default function AiConversations({ demo }: { demo: boolean }) {
  const [rows, setRows] = useState<ThreadRow[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState<ThreadRow | null>(null);

  useEffect(() => {
    if (demo || open) return;
    let alive = true;
    listThreads().then((r) => {
      if (!alive) return;
      if (r) setRows(r); else setFailed(true);
    });
    return () => { alive = false; };
  }, [demo, open]);

  if (open) {
    return (
      <div className="as-conv-open">
        <div className="aa-bar">
          <button type="button" className="btn small" onClick={() => setOpen(null)}>
            <Line name="back" /> <span>All conversations</span>
          </button>
          <span className="sub">{placeName(open.place_key)} · {ago(open.updated_at)}</span>
        </div>
        <div className="as-chat-wrap">
          <AiChat key={open.id} threadId={open.id} place={{ key: open.place_key, context: open.context && typeof open.context === "object" && "view" in open.context ? open.context : { view: "ai" } }} />
        </div>
      </div>
    );
  }

  if (demo) return <p className="plan-msg">Sign in to see your saved conversations. They are kept for you on every device.</p>;
  if (failed) return <p className="plan-msg">Saved conversations are not switched on yet for this workspace. Your chats are still kept in this browser.</p>;
  if (!rows) return <p className="plan-msg">Loading…</p>;

  return (
    <div className="aa">
      <div className="aa-bar">
        <span className="sub">{rows.length ? `${rows.length.toLocaleString()} saved · newest first · only you can see them` : "Nothing yet"}</span>
      </div>
      {rows.length ? (
        <ol className="aa-list">
          {rows.map((r) => (
            <li key={r.id} className="as-conv">
              <span className="as-conv-ic" aria-hidden="true"><Line name="sparkle" /></span>
              <button type="button" className="aa-main as-conv-open-btn" onClick={() => setOpen(r)}>
                <p><b>{r.title || "Conversation"}</b></p>
                <p className="aa-sum">{placeName(r.place_key)}</p>
              </button>
              <div className="aa-side">
                <small>{ago(r.updated_at)}</small>
                <button type="button" className="link-btn" aria-label={`Delete “${r.title || "Conversation"}”`}
                  onClick={async () => {
                    if (!(await askConfirm("Delete this conversation? It is gone on every device.", { ok: "Delete", danger: true }))) return;
                    if (await deleteThread(r.id)) setRows((all) => (all ?? []).filter((x) => x.id !== r.id));
                  }}>Delete</button>
              </div>
            </li>
          ))}
        </ol>
      ) : <p className="plan-msg">When you ask Kestrel AI something, here or on any page, the conversation is saved here.</p>}
    </div>
  );
}
