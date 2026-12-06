"use client";

// The Kestrel AI chat. It lives in the App (sidebar → Kestrel AI → Chat).
//
// The chat is part of the App page, not a page of its own: it has no frame, no title bar
// and no colour wash. It sits on the App's canvas and takes the App's colours from the
// App's own theme tokens, so Light, Dark and Gradient all look like one thing with the
// rest of the App and there is nothing to switch.
//
// There is no sign-in screen here: the chat uses the session the person already has, and
// falls back to a scripted answer when there is none.
//
// While Kestrel works, the reply shows a live Thinking section: the real steps as they
// happen (from the route's tool events) and the model's own thinking when it shares it.
// When the answer arrives the section folds into "Thought for 6s", which opens again on a
// click. The answer then flows in word by word, each word settling from a soft blur, with a
// caret at the writing point that goes away when the answer is complete. While Kestrel is
// working, the wing beats and little stars spin around the mark.

import { Fragment, useCallback, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from "react";
import { DOUBLE_CHECK, KEEP_GOING_Q, toBlocks, type AskContext, type ProposedAction } from "@/lib/assistant";
import { scriptedTurn, STARTERS, type Receipt, type Turn } from "@/lib/ai-chat-script";
import { liveTurn, runProposedAction, type LiveMessage } from "@/lib/ai-chat-live";
import { loadThread, saveThread } from "@/lib/ai-threads";
import { Line, MARK_PATHS } from "@/components/ui";
import { Check, ChevronDown, CircleAlert, LoaderCircle, RotateCcw } from "lucide-react";
import "./ai-chat.css";

const styles: Record<string, string> = new Proxy({} as Record<string, string>, {
  get: (_, prop: string) => `kchat-${prop}`,
});

type Msg = {
  id: string;
  role: "user" | "bot";
  text?: string;     // the person's question
  files?: string[];  // files they attached
  turn?: Turn;       // what Kestrel did and said
  phase?: "thinking" | "answer";
  sig?: string;      // the live route's signature for this answer, so the chat can continue
  memo?: string; memoSig?: string;   // what a "not finished yet" answer looked up (signed), sent back with "keep going"
  thoughts?: string[]; // the model's own thinking, when it shared it (live answers only)
  thoughtAt?: number[]; // how many steps had started when each piece of thinking began (for the order)
  startedAt?: number;  // when the question was sent (ms), for the live timer
  tookMs?: number;     // how long Kestrel worked before the answer, for "Thought for 6s"
  failed?: boolean;    // the answer is an error message
  live?: boolean;      // the answer is still streaming in
  error?: string;      // it stopped partway: shown under what was written, with Try again
  retryQ?: string;     // the question, for Try again
  actions?: ProposedAction[];
  auto?: boolean;      // "keep going", sent by the chat itself after an answer ran out of time (Phase 4)
};

// A long task keeps going by itself at most this many times (each one a new answer, with its own time and one of
// the day's messages), so it can work for about four minutes in all.
const KEEP_GOING_MAX = 3;

const SAVE_KEY = "kestrel-ai-chat-v1";

// An answer keeps going when the person leaves Kestrel AI (for Lead Brain, Leads, ...): opening Kestrel AI
// again mounts a new chat, so the answer is handed to whichever chat is open now, or written into the saved
// copy when none is. Before (30 Nov 2026) the answer went to the closed chat and was lost, and the saved
// copy kept the question on "Thinking" forever.
// Each conversation has its own bridge: the main chat, and one per place it is asked from (Lead Brain, a lead...),
// so a question on Lead Brain never waits for, or lands in, the main chat.
type Bridge = {
  set: ((fn: (all: Msg[]) => Msg[]) => void) | null;   // the open chat's setMsgs, once its saved copy is back
  setBusy: ((b: boolean) => void) | null;
  busy: { current: boolean };                           // one question at a time in this conversation
  running: Set<string>;                                 // answers still being worked out (bot message ids)
};
const bridges = new Map<string, Bridge>();
function bridgeFor(key: string): Bridge {
  let b = bridges.get(key);
  if (!b) { b = { set: null, setBusy: null, busy: { current: false }, running: new Set() }; bridges.set(key, b); }
  return b;
}

// This browser's copy: the messages, when they last changed (at, ms) and the saved conversation's id (thread).
type LocalCopy = { msgs: Msg[]; at?: number; thread?: string | null };
function updateSaved(key: string, fn: (all: Msg[]) => Msg[]) {
  try {
    const saved = JSON.parse(localStorage.getItem(key) || "null") as LocalCopy | null;
    if (saved && Array.isArray(saved.msgs)) localStorage.setItem(key, JSON.stringify({ ...saved, msgs: fn(saved.msgs), at: Date.now() }));
  } catch { /* private window */ }
}

// The name a saved conversation shows in Kestrel AI → Conversations: its first question.
function titleOf(msgs: Msg[]): string {
  const q = msgs.find((m) => m.role === "user" && m.text)?.text ?? "";
  return q.replace(/\s+/g, " ").trim().slice(0, 120) || "Conversation";
}

// A saved answer still on "Thinking" that nothing is working on (the page was reloaded or closed mid-answer)
// becomes a stopped answer with Try again, instead of a timer that counts up forever.
const STOPPED = "This answer stopped because the page was closed or reloaded. Try again.";
function settleOrphans(all: Msg[], bridge: Bridge): Msg[] {
  return all.map((m, i) => {
    if (m.role !== "bot" || bridge.running.has(m.id) || (m.phase !== "thinking" && !m.live)) return m;
    const q = all[i - 1]?.role === "user" ? all[i - 1].text : undefined;
    const partial = m.turn?.answer?.trim() || "";
    return {
      ...m, phase: "answer", live: false, failed: !partial, error: STOPPED, retryQ: q,
      tookMs: m.tookMs ?? undefined,
      turn: { ...(m.turn ?? { receipts: [], context: { title: "What I am looking at", rows: [] } }), steps: (m.turn?.steps ?? []).map((s) => ({ ...s, state: "done" as const })), answer: partial },
    } as Msg;
  });
}

// The chat never waits longer than this for one answer, whatever happens on the way (a sign-in check that
// never returns, a stream that never ends). The route itself stops at about 50s.
const ANSWER_WATCHDOG_MS = 80_000;

type ChatTheme = "light" | "dark";

const KIND_ICON: Record<Receipt["kind"], string> = {
  leads: "people", replies: "inbox", campaigns: "folder", accounts: "mail",
  business: "building", rules: "sliders", sequence: "list",
};

// Animation speed for Kestrel AI answers. The scripted (demo) steps take ANIM_THINK_MS each.
// The page follows the model's real writing. Tokens arrive in bursts, so the words on the
// page catch up with what has arrived at a speed that grows with how far behind they are
// (FLOW_CATCHUP per second of the backlog, never slower than FLOW_MIN_CPS characters a
// second): steady when the model is steady, quick when a burst lands, never a wall of text.
const ANIM_THINK_MS = 430;
const FLOW_CATCHUP = 3;
const FLOW_MIN_CPS = 80;

// The commands you can type after "/" (like Claude's slash commands).
const COMMANDS = [
  { cmd: "/campaigns", label: "Campaigns", q: "How are my campaigns doing?" },
  { cmd: "/replies", label: "Replies", q: "Which replies need an answer?" },
  { cmd: "/accounts", label: "Email accounts", q: "Are my email accounts ready to send?" },
  { cmd: "/write", label: "Write emails", q: "Write emails for my Good leads" },
];

// A four-point star, the same shape as the brand sparkle and Gemini's icon.
const SPARK_PATH = "M12 1.8c.55 5.85 3.85 9.15 9.7 9.7-5.85.55-9.15 3.85-9.7 9.7-.55-5.85-3.85-9.15-9.7-9.7 5.85-.55 9.15-3.85 9.7-9.7Z";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const calm = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

// The App's look right now. The chat only reads it (the App owns the theme); the
// colours themselves come from the App's CSS variables, so they follow the App
// with no work at all.
function appLook(): ChatTheme {
  const t = document.documentElement.dataset.theme;
  if (t === "dark" || t === "light") return t;
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

// A particle in Gemini's shape: a small four-point star in the brand gradient.
// While Kestrel is working, these stars turn and drift around the mark.
function GemStar({ size = 9, delay = 0, x = "0px", y = "0px", className }: {
  size?: number; delay?: number; x?: string; y?: string; className?: string;
}) {
  const uid = useId();
  const gid = `gGem${uid.replace(/[^a-zA-Z0-9_-]/g, "")}`;
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      aria-hidden="true"
      style={{ "--mx": x, "--my": y, animationDelay: `${delay}ms` } as CSSProperties}
    >
      <defs>
        <linearGradient id={gid} x1="0" y1="1" x2="1" y2="0">
          <stop offset="0%" stopColor="#7EA5DE" />
          <stop offset="55%" stopColor="#8B5CF6" />
          <stop offset="100%" stopColor="#F472B6" />
        </linearGradient>
      </defs>
      <path d={SPARK_PATH} fill={`url(#${gid})`} />
    </svg>
  );
}

// The Kestrel mark, drawn as ink only (no tile around it). The three feathers
// are the wing: while Kestrel is thinking or searching, the wing beats, and
// little motes drift around it. It takes the text colour of the App's theme.
function KMark({ size = 20, busy = false }: { size?: number; busy?: boolean; theme?: ChatTheme }) {
  const paint = "currentColor";
  return (
    <span className={`${styles.kWrap} ${busy ? styles.kBusy : ""}`}>
      <svg className={styles.kmark} width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
        <rect {...MARK_PATHS.stem} fill={paint} />
        {MARK_PATHS.feathers.map((f, i) => (
          <path key={f.d} d={f.d} fill={paint} opacity={f.opacity} className={styles.feather} style={{ animationDelay: `${i * 140}ms` }} />
        ))}
        <path d={MARK_PATHS.leg} fill={paint} />
      </svg>
      {busy ? (
        <span className={styles.motes} aria-hidden="true">
          <GemStar className={styles.mote} size={10} delay={0} x="-7px" y="-8px" />
          <GemStar className={styles.mote} size={8} delay={420} x="8px" y="-5px" />
          <GemStar className={styles.mote} size={9} delay={840} x="6px" y="8px" />
        </span>
      ) : null}
    </span>
  );
}

// The paperclip and the up arrow, drawn here so the shared icon map stays
// untouched (another session is editing it).
function Paperclip({ size = 17 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.57a2 2 0 0 1-2.83-2.83l8.49-8.48" />
    </svg>
  );
}

function ArrowUp({ size = 17 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 19V5" />
      <path d="m5 12 7-7 7 7" />
    </svg>
  );
}

// The answer is split into blocks (paragraphs, bullet lists, **bold**) and then
// into single lines. Every word keeps its place in the line, so the answer can
// be written out one word at a time.
type Word = { i: number; line: number; t: string; bold: boolean; last: boolean };
type LineRow = { line: number; block: number; item: boolean; words: Word[] };

function buildAnswer(text: string) {
  const blocks = toBlocks(text);
  const lines: LineRow[] = [];
  const flat: Word[] = [];
  blocks.forEach((b, bi) => {
    const raw = b.type === "p" ? b.text.split("\n") : b.items;
    raw.forEach((lineText) => {
      const li = lines.length;
      const words: Word[] = [];
      lineText.split(/(\*\*[^*]+\*\*)/g).forEach((part) => {
        if (!part) return;
        const bold = /^\*\*[^*]+\*\*$/.test(part);
        const body = bold ? part.slice(2, -2) : part;
        body.split(/\s+/).filter(Boolean).forEach((w) => {
          const word: Word = { i: flat.length, line: li, t: w, bold, last: false };
          words.push(word);
          flat.push(word);
        });
      });
      if (words.length) words[words.length - 1].last = true;
      lines.push({ line: li, block: bi, item: b.type !== "p", words });
    });
  });
  return { blocks, lines, flat };
}

// One line of the answer. Only the words written so far are on the page; while the
// answer is flowing, each new word settles into place from a soft blur.
function FlowLine({ row, shown, flow }: { row: LineRow; shown: number; flow: boolean }) {
  const words = row.words.filter((w) => w.i < shown);
  return (
    <span className={styles.wordRow}>
      {words.map((w, k) => (
        <Fragment key={w.i}>
          <span className={flow ? styles.flowWord : undefined}>{w.bold ? <strong>{w.t}</strong> : w.t}</span>
          {k < words.length - 1 ? " " : null}
        </Fragment>
      ))}
    </span>
  );
}

// The answer, written onto the page as it streams in. While `animate` is on, the words
// follow the text that has arrived (see FLOW_*), each settling in from a soft blur, with a
// caret at the writing point; the caret goes away the moment the answer is complete
// (`live` is off and every word is out). An answer that was already written (an earlier
// message, or a chat restored from this browser) is shown whole, with no animation.
function StreamAnswer({ text, live = false, animate, onDone, onTick }: {
  text: string; live?: boolean; animate: boolean; onDone?: () => void; onTick?: () => void;
}) {
  const { blocks, lines, flat } = useMemo(() => buildAnswer(live ? openBold(text) : text), [text, live]);
  // Where each word ends, in characters, so the pace is the same for long and short words.
  const ends = useMemo(() => {
    const out: number[] = [];
    for (const w of flat) out.push((out[out.length - 1] ?? 0) + w.t.length + 1);
    return out;
  }, [flat]);
  const [shown, setShown] = useState(() => (animate && !calm() ? 0 : flat.length));
  // Whether this answer animated when it first appeared: words keep their entrance
  // only then, so a finished answer never flashes again.
  const [flow] = useState(() => animate && !calm());
  // The newest text and callbacks live in refs, so new tokens never restart the writing.
  const now = useRef({ ends, live, words: flat.length });
  const doneRef = useRef(onDone);
  const tickRef = useRef(onTick);
  useEffect(() => {
    now.current = { ends, live, words: flat.length };
    doneRef.current = onDone;
    tickRef.current = onTick;
  });

  useEffect(() => {
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      doneRef.current?.();
    };
    if (!animate || calm()) {
      let raf = 0;
      // No animation: show everything that has arrived, and finish once the stream ends.
      const frame = () => {
        setShown(now.current.words);
        tickRef.current?.();
        if (!now.current.live) { finish(); return; }
        raf = requestAnimationFrame(frame);
      };
      raf = requestAnimationFrame(frame);
      return () => cancelAnimationFrame(raf);
    }
    let revealed = 0;   // characters on the page
    let count = 0;      // words on the page
    let last = performance.now();
    let raf = 0;
    const frame = (t: number) => {
      const dt = Math.min(0.1, (t - last) / 1000);
      last = t;
      const { ends: e, live: streaming, words } = now.current;
      const total = e[e.length - 1] ?? 0;
      const backlog = total - revealed;
      if (backlog > 0) revealed = Math.min(total, revealed + Math.max(FLOW_MIN_CPS * dt, backlog * FLOW_CATCHUP * dt));
      let n = 0;
      while (n < words && e[n] <= revealed + 0.5) n++;
      // While the model is still writing, the last word may not be complete yet: hold it back.
      if (streaming && n === words && n > 0) n -= 1;
      if (n !== count) {
        count = n;
        setShown(n);
        tickRef.current?.();
      }
      if (!streaming && count >= words) { finish(); return; }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [animate]);

  const streaming = animate && (live || shown < flat.length);
  const newest = Math.min(shown, flat.length) - 1;
  const lastLine = newest >= 0 ? flat[newest].line : -1;
  const visible = lines.filter((l) => l.line <= lastLine);
  const caret = <span className={styles.caret} aria-hidden="true" />;
  const withCaret = (r: LineRow) => (streaming && r.line === lastLine ? caret : null);

  return (
    <div className={styles.answer} aria-busy={streaming || undefined}>
      {streaming && !visible.length ? <p>{caret}</p> : null}
      {blocks.map((b, bi) => {
        const rows = visible.filter((l) => l.block === bi);
        if (!rows.length) return null;
        if (b.type === "ul" || b.type === "ol") {
          const List = b.type;
          return (
            <List key={bi}>
              {rows.map((r) => <li key={r.line}><FlowLine row={r} shown={shown} flow={flow} />{withCaret(r)}</li>)}
            </List>
          );
        }
        return (
          <p key={bi}>
            {rows.map((r) => (
              <span key={r.line} className={styles.pLine}>
                <FlowLine row={r} shown={shown} flow={flow} />{withCaret(r)}
              </span>
            ))}
          </p>
        );
      })}
    </div>
  );
}

// While the answer is still arriving, a **bold** that has opened but not closed yet would
// show its stars: drop the unfinished opening until its closing stars arrive.
function openBold(text: string) {
  const marks = text.split("**").length - 1;
  if (marks % 2 === 0) return text;
  const i = text.lastIndexOf("**");
  return text.slice(0, i) + text.slice(i + 2);
}

// Seconds since a moment, counting up once a second while Kestrel is thinking.
function Elapsed({ since }: { since?: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  if (!since) return null;
  return <>{Math.max(0, Math.floor((now - since) / 1000))}s</>;
}

const seconds = (ms: number) => `${Math.max(1, Math.round(ms / 1000))}s`;

// The thinking process. While Kestrel works it is open and live: a shimmering
// "Thinking" with a timer, each real step as it happens (a spinner on the one running,
// a tick on the ones done) and the model's own thinking when it shares it. When the
// answer arrives it folds into one line, "Thought for 6s · 3 steps", which opens again
// on a click.
function ThinkBlock({ m, theme, writing }: { m: Msg; theme: ChatTheme; writing: boolean }) {
  const [open, setOpen] = useState(false);
  const bodyId = useId();
  const thoughtsRef = useRef<HTMLParagraphElement>(null);
  const steps = m.turn?.steps ?? [];
  const thoughts = m.thoughts ?? [];
  const working = m.phase !== "answer";
  const has = steps.length > 0 || thoughts.length > 0;
  const expanded = working ? has : open && has;

  // Keep the newest thinking in view while it arrives.
  const lastThought = thoughts[thoughts.length - 1] ?? "";
  useEffect(() => {
    const el = thoughtsRef.current;
    if (el && working) el.scrollTop = el.scrollHeight;
  }, [lastThought, working]);

  // Thinking and steps in the order they happened: each piece of thinking sits after the
  // steps that had started when it began. (Older saved chats have no order: thinking last.)
  const at = m.thoughtAt ?? [];
  const thoughtRow = (i: number) => (
    <li className={styles.thought} key={`t${i}`}>
      <p className={styles.thoughtText} ref={i === thoughts.length - 1 ? thoughtsRef : undefined}>{thoughts[i]}</p>
    </li>
  );
  const rows: ReactNode[] = [];
  for (let k = 0; k <= steps.length; k++) {
    thoughts.forEach((_, i) => { if ((at[i] ?? steps.length) === k) rows.push(thoughtRow(i)); });
    const s = steps[k];
    if (s) rows.push(
      <li className={`${styles.step} ${s.state === "running" ? styles.stepRun : ""}`} key={s.id}>
        <span className={styles.stepIcon} aria-hidden="true">
          {s.state === "running" ? <LoaderCircle className={styles.spin} size={13} strokeWidth={2.2} />
            : s.state === "done" ? <Check size={13} strokeWidth={2.4} />
            : <span className={`${styles.dot} ${styles.dotWait}`} />}
        </span>
        <span className={styles.stepText}>
          <span className={styles.stepLabel}>{s.label}</span>
          {s.detail ? <span className={styles.stepDetail}>{s.detail}</span> : null}
        </span>
        <span className={styles.stepMs}>{s.state === "done" && s.ms ? (s.ms >= 1000 ? `${(s.ms / 1000).toFixed(1)}s` : `${s.ms} ms`) : ""}</span>
      </li>,
    );
  }

  const took = m.tookMs ?? (steps.some((s) => s.ms) ? steps.reduce((n, s) => n + (s.ms || 0), 0) : undefined);
  const label = working ? "Thinking" : m.failed ? "Could not answer" : took ? `Thought for ${seconds(took)}` : "Thought through";
  const meta = working
    ? <Elapsed since={m.startedAt} />
    : steps.length ? `${steps.length} ${steps.length === 1 ? "step" : "steps"}` : null;

  const head = (
    <>
      <KMark size={22} busy={working || writing} theme={theme} />
      <span className={`${styles.thinkLabel} ${working ? styles.shimmer : ""}`}>{label}</span>
      {meta ? <span className={styles.thinkMeta}>{meta}</span> : null}
      {!working && has ? <ChevronDown className={styles.thinkChevron} size={15} strokeWidth={1.8} aria-hidden="true" /> : null}
    </>
  );

  return (
    <div className={`${styles.think} ${expanded ? styles.thinkOpen : ""}`}>
      {!working && has ? (
        <button
          type="button"
          className={`${styles.botHead} ${styles.thinkToggle}`}
          aria-expanded={open}
          aria-controls={bodyId}
          onClick={() => setOpen((o) => !o)}
        >
          {head}
        </button>
      ) : (
        <div className={styles.botHead} role={working ? "status" : undefined}>{head}</div>
      )}
      {has ? (
        <div className={styles.thinkBody} id={bodyId} aria-hidden={!expanded}>
          <div className={styles.thinkInner}>
            <ol className={styles.steps}>{rows}</ol>
          </div>
        </div>
      ) : null}
    </div>
  );
}

// The search receipts: exactly what it searched for, and how much it found.
function ActionCards({ actions }: { actions: ProposedAction[] }) {
  const [armed, setArmed] = useState<Record<string, boolean>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [done, setDone] = useState<Record<string, { ok: boolean; msg: string }>>({});

  async function run(a: ProposedAction) {
    if (DOUBLE_CHECK.includes(a.kind) && !armed[a.id]) {
      setArmed((p) => ({ ...p, [a.id]: true }));
      return;
    }
    setBusyId(a.id);
    const res = await runProposedAction(a);
    setBusyId(null);
    setDone((p) => ({ ...p, [a.id]: res }));
  }

  return (
    <div style={{ display: "grid", gap: "8px", marginTop: "10px" }}>
      {actions.map((a) => {
        const res = done[a.id];
        return (
          <div
            key={a.id}
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "10px",
              padding: "10px 12px",
              borderRadius: "12px",
              border: "1px solid var(--line, var(--ds-border-subtle))",
            }}
          >
            <span style={{ fontSize: "13px" }}>{a.summary}</span>
            {res ? (
              <span className={`tag ${res.ok ? "ok" : "bad"}`}>{res.msg}</span>
            ) : (
              <button
                type="button"
                className="btn primary small"
                disabled={busyId === a.id}
                onClick={() => void run(a)}
              >
                {busyId === a.id ? "Running…" : armed[a.id] ? "Click again to confirm" : "Confirm"}
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}

function Receipts({ receipts }: { receipts: Receipt[] }) {
  if (!receipts.length) return null;
  return (
    <div className={styles.receipts}>
      {receipts.map((r) => (
        <span className={styles.receipt} key={r.id}>
          <Line name={KIND_ICON[r.kind]} />
          <span className={styles.receiptQuery}>{r.query}</span>
          <span className={styles.receiptCount}>{r.count}</span>
        </span>
      ))}
    </div>
  );
}

// A question handed in from the App (the search box at the top) or from the
// address bar (?q=). The id makes sure the same question twice still asks twice.
// context: where it was asked (Lead Brain, an open lead...). The chat keeps it for the follow-ups too, until New chat.
export type ChatQuestion = { text: string; id: number; context?: AskContext | null };

// A conversation that belongs to one place in the App (Lead Brain, one lead...). It is saved on its own, always
// sends that place's context, and shows as a compact panel (no Context rail).
export type ChatPlace = { key: string; context: AskContext; starters?: { q: string; hint: string }[] };

export default function AiChat({ question, onAsked, place, threadId }: {
  question?: ChatQuestion | null;
  onAsked?: () => void;         // called once the question has been sent
  place?: ChatPlace;
  threadId?: string | null;     // open this saved conversation (Kestrel AI → Conversations)
}) {
  const placeKey = place?.key ?? "main";
  const saveKey = threadId ? `kestrel-ai-thread-v1:${threadId}` : place ? `kestrel-ai-place-v1:${place.key}` : SAVE_KEY;
  // The saved conversation (database) this chat writes to; null until the first save, and again after New chat.
  const savedId = useRef<string | null>(null);
  // Right after loading, the conversation is already saved: the first change to msgs is the load itself.
  const skipSave = useRef(true);
  const bridge = bridgeFor(saveKey);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [railOpen, setRailOpen] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [files, setFiles] = useState<string[]>([]);
  const [listening, setListening] = useState(false);
  const [theme, setTheme] = useState<ChatTheme>("light");
  // Which answer is being written right now. The mark keeps working until the
  // last word is out.
  const [writingId, setWritingId] = useState<string | null>(null);
  const thread = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  // The busy flag as a ref too, so a question can be started from a click
  // handler without waiting for the next render.
  const busyRef = bridge.busy;
  // Whether the conversation is pinned to the newest message. It is released
  // when the person scrolls up to read, and taken again when they come back.
  const stick = useRef(true);
  // Where the conversation was started from (see ChatQuestion). Sent with every question of this chat.
  const where = useRef<AskContext | null>(place?.context ?? null);
  // Phase 4: the next "keep going" round to send (its number), set when an answer ran out of time with work done.
  const [keepGoing, setKeepGoing] = useState(0);
  // In a place, the context follows the page (another step clicked, another lead traced).
  const placeContext = place?.context;
  useEffect(() => { if (placeContext) where.current = placeContext; }, [placeContext]);

  // The App's look. The chat only reads it, so a change in Profile →
  // Appearance reaches the chat too.
  useEffect(() => {
    const apply = () => setTheme(appLook());
    const t = setTimeout(apply, 0);
    const watcher = new MutationObserver(apply);
    watcher.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    const scheme = window.matchMedia("(prefers-color-scheme: dark)");
    const onScheme = () => { if (!document.documentElement.dataset.theme) apply(); };
    scheme.addEventListener?.("change", onScheme);
    return () => {
      clearTimeout(t);
      watcher.disconnect();
      scheme.removeEventListener?.("change", onScheme);
    };
  }, []);

  // The conversation comes back from this browser's copy and from the saved one (every device), whichever is newer.
  // A question handed in waits for this (it is asked only once loaded is true), so it is never wiped by the load.
  useEffect(() => {
    const bridge = bridgeFor(saveKey);
    let alive = true;
    const t = setTimeout(async () => {
      let local: LocalCopy | null = null;
      try { local = JSON.parse(localStorage.getItem(saveKey) || "null") as LocalCopy | null; } catch { /* private window */ }
      if (local && !Array.isArray(local.msgs)) local = null;
      const remote = await loadThread(placeKey, threadId);
      if (!alive) return;
      const remoteAt = remote ? Date.parse(remote.updated_at) || 0 : 0;
      let start: Msg[] = local?.msgs ?? [];
      savedId.current = local?.thread ?? null;
      // Newer here (an answer that came in after the person left, or New chat): keep it, and save it.
      skipSave.current = !(local && (local.at ?? 0) > remoteAt + 2_000);
      if (remote && Array.isArray(remote.msgs) && (threadId || !local || (local.at ?? 0) <= remoteAt + 2_000)) {
        start = remote.msgs as Msg[];
        savedId.current = remote.id;
        skipSave.current = true;
      }
      setMsgs(settleOrphans(start, bridge));
      // From now on, answers still being worked out (maybe asked before the person left) land here.
      bridge.set = setMsgs;
      bridge.setBusy = setBusy;
      setBusy(bridge.busy.current);
      setLoaded(true);
    }, 0);
    return () => {
      alive = false;
      clearTimeout(t);
      if (bridge.set === setMsgs) bridge.set = null;
      if (bridge.setBusy === setBusy) bridge.setBusy = null;
    };
  }, [saveKey, placeKey, threadId]);
  // Every change is kept in this browser at once, and saved for every device once no answer is still coming in.
  useEffect(() => {
    if (!loaded) return;
    const skip = skipSave.current;
    skipSave.current = false;
    const keep = (at: number) => {
      try { localStorage.setItem(saveKey, JSON.stringify({ msgs, at, thread: savedId.current })); } catch { /* private window */ }
    };
    if (skip) {
      // Just loaded: keep the copy here, with the time it was saved, so the newer one still wins next time.
      try {
        const was = JSON.parse(localStorage.getItem(saveKey) || "null") as LocalCopy | null;
        keep(was?.at && was.thread === savedId.current ? was.at : Date.now() - 5_000);
      } catch { /* private window */ }
      return;
    }
    keep(Date.now());
    if (!msgs.length || msgs.some((m) => m.role === "bot" && (m.phase === "thinking" || m.live))) return;
    const timer = setTimeout(() => {
      void saveThread({ id: savedId.current, placeKey, title: titleOf(msgs), context: where.current, msgs }).then((id) => {
        if (!id) return;
        savedId.current = id;
        keep(Date.now());
      });
    }, 800);
    return () => clearTimeout(timer);
  }, [msgs, loaded, saveKey, placeKey]);

  // The conversation follows the newest message, unless the person has
  // scrolled up to read something.
  const toEnd = useCallback((smooth = false) => {
    const el = thread.current;
    if (!el || !stick.current) return;
    el.scrollTo({ top: el.scrollHeight, behavior: smooth && !calm() ? "smooth" : "auto" });
  }, []);
  useEffect(() => { toEnd(true); }, [msgs, toEnd]);

  // Goes to whichever chat is open now, or to the saved copy when the person has left Kestrel AI.
  const patch = useCallback((id: string, fn: (m: Msg) => Msg) => {
    const apply = (all: Msg[]) => all.map((m) => (m.id === id ? fn(m) : m));
    const bridge = bridgeFor(saveKey);
    if (bridge.set) bridge.set(apply); else updateSaved(saveKey, apply);
  }, [saveKey]);

  // Asks a question. It says whether the question actually started, so a
  // question that arrives while Kestrel is busy can wait instead of being lost.
  // `replace` (Try again) takes the failed question and answer out first and asks again.
  const ask = useCallback((question: string, replace?: string[], round = 0): boolean => {
    const q = question.trim();
    if (!q || busyRef.current) return false;
    const gone = new Set(replace ?? []);
    const before = msgs.filter((m) => !gone.has(m.id));
    const uid = `${Date.now()}${Math.random().toString(36).slice(2, 7)}`;
    const userId = `u-${uid}`;
    const botId = `b-${uid}`;
    const sent = files;
    setText("");
    setFiles([]);
    busyRef.current = true;
    setBusy(true);
    bridge.running.add(botId);

    // The scripted answer, used when this browser has no session.
    const scripted = scriptedTurn(q);
    const t0 = Date.now();

    setMsgs((all) => [
      ...all.filter((m) => !gone.has(m.id)),
      { id: userId, role: "user", text: q, files: sent, ...(round ? { auto: true } : {}) },
      { id: botId, role: "bot", phase: "thinking", startedAt: t0, thoughts: [], turn: { steps: [], answer: "", receipts: [], context: { title: "What I am looking at", rows: [] } } },
    ]);

    // The live answer, when this browser has a session. The route uses that
    // session silently: there is no log-in page here. With no session (or with
    // the AI not switched on yet) the scripted answer is used instead.
    const history: LiveMessage[] = [
      ...before.flatMap((m): LiveMessage[] => {
        if (m.role === "user" && m.text) return [{ role: "user", content: m.text }];
        // Only the live answers carry the server's signature, so only they can
        // be sent back.
        if (m.role === "bot" && m.sig && m.turn?.answer) return [{ role: "assistant", content: m.turn.answer, sig: m.sig, ...(m.memo && m.memoSig ? { memo: m.memo, memoSig: m.memoSig } : {}) }];
        return [];
      }),
      { role: "user", content: q },
    ];

    const idle = () => { bridge.running.delete(botId); busyRef.current = false; bridge.setBusy?.(false); };

    void (async () => {
      // Never leave the answer on "Thinking": any unexpected failure becomes a visible error.
      // The answer streams in: thinking first (the Thinking section stays open), then the
      // answer text (the section folds into "Thought for Xs" and the words follow the model).
      let writing = false;
      let over = false;   // after the watchdog gives up, late pieces of the answer are ignored
      let watchdog: ReturnType<typeof setTimeout> | undefined;
      const tooLong = new Promise<Awaited<ReturnType<typeof liveTurn>>>((resolve) => {
        watchdog = setTimeout(() => resolve({ kind: "error", error: "Kestrel AI took too long. Try again." }), ANSWER_WATCHDOG_MS);
      });
      const live = await Promise.race([tooLong, liveTurn(history, {
        onSteps: (steps) => !over && patch(botId, (m) => ({ ...m, turn: { ...m.turn!, steps } })),
        onThinking: (thoughts, thoughtAt) => !over && patch(botId, (m) => ({ ...m, thoughts, thoughtAt })),
        onText: (answer) => {
          if (over) return;
          if (answer && !writing) { writing = true; setWritingId(botId); }
          // A note before a tool call is taken back (it moves into the thinking): back to Thinking.
          if (!answer) writing = false;
          patch(botId, (m) => ({
            ...m,
            phase: answer ? "answer" : "thinking",
            live: Boolean(answer),
            tookMs: answer ? (m.tookMs ?? Date.now() - t0) : undefined,
            turn: { ...m.turn!, answer },
          }));
        },
      }, where.current).catch((): Awaited<ReturnType<typeof liveTurn>> => ({ kind: "error", error: "Kestrel AI could not answer just now. Try again." }))])
        .finally(() => { over = true; clearTimeout(watchdog); });

      if (live.kind === "live") {
        const rows = live.usage ? [{ label: "Messages today", value: `${live.usage.used} of ${live.usage.limit}` }] : [];
        patch(botId, (m) => ({
          ...m,
          phase: "answer",
          live: false,
          sig: live.sig,
          memo: live.memo,
          memoSig: live.memoSig,
          actions: live.actions,
          thoughts: live.thoughts,
          thoughtAt: live.thoughtAt,
          tookMs: m.tookMs ?? Date.now() - t0,
          turn: { steps: live.steps, answer: live.text, receipts: [], context: { title: "What I am looking at", rows }, ai: live.ai },
        }));
        setWritingId(botId);
        idle();
        // Not finished, but work was done: carry on by itself, while this chat is still open.
        if (live.more && round < KEEP_GOING_MAX && bridgeFor(saveKey).set) setKeepGoing(round + 1);
        return;
      }

      if (live.kind === "error") {
        // Keep the steps, thinking and any words that did arrive, so the person can see how
        // far it got, and offer Try again.
        const partial = live.partial;
        patch(botId, (m) => ({
          ...m,
          phase: "answer",
          live: false,
          failed: !partial,
          error: live.error,
          retryQ: q,
          thoughts: live.thoughts?.length ? live.thoughts : m.thoughts,
          thoughtAt: live.thoughts?.length ? live.thoughtAt : m.thoughtAt,
          tookMs: m.tookMs ?? Date.now() - t0,
          turn: { steps: (m.turn?.steps ?? []).map((s) => ({ ...s, state: "done" as const })), answer: partial ?? "", receipts: [], context: { title: "What I am looking at", rows: [] } },
        }));
        setWritingId(botId);
        idle();
        return;
      }

      // No session: the scripted answer, one step at a time.
      patch(botId, (m) => ({ ...m, turn: { ...m.turn!, steps: scripted.steps.map((s) => ({ ...s, state: "waiting" as const })) } }));
      for (const step of scripted.steps) {
        patch(botId, (m) => ({ ...m, turn: { ...m.turn!, steps: m.turn!.steps.map((s) => (s.id === step.id ? { ...s, state: "running" as const } : s)) } }));
        await sleep(calm() ? 60 : ANIM_THINK_MS);
        patch(botId, (m) => ({ ...m, turn: { ...m.turn!, steps: m.turn!.steps.map((s) => (s.id === step.id ? { ...s, state: "done" as const, ms: step.ms } : s)) } }));
        await sleep(calm() ? 20 : 150);
      }
      patch(botId, (m) => ({ ...m, phase: "answer", tookMs: Date.now() - t0, turn: { ...m.turn!, answer: scripted.answer, receipts: scripted.receipts, context: scripted.context } }));
      setWritingId(botId);
      idle();
    })();

    return true;
  }, [patch, files, msgs, bridge, busyRef, saveKey]);

  // A question handed in from the App (the search box at the top) or from the
  // address bar (?q=) is asked once. It waits for the saved conversation to come
  // back first: asking before the restore would wipe the new question with the
  // saved one.
  const askedId = useRef<number | null>(null);
  const askedUrl = useRef(false);
  // The latest ask() and onAsked(), so sending the question does not have to
  // wait for them to be stable.
  const askRef = useRef(ask);
  const onAskedRef = useRef(onAsked);
  useEffect(() => {
    askRef.current = ask;
    onAskedRef.current = onAsked;
  });
  // Sends "keep going" once the finished note is on screen (the chat is free again by then).
  useEffect(() => {
    if (!keepGoing) return;
    const t = setTimeout(() => {
      setKeepGoing(0);
      askRef.current(KEEP_GOING_Q, undefined, keepGoing);
    }, 600);
    return () => clearTimeout(t);
  }, [keepGoing]);
  useEffect(() => {
    if (!loaded) return;
    const urlQuestion = () => {
      if (typeof window === "undefined") return "";
      return (new URLSearchParams(window.location.search).get("q") || "").trim();
    };
    const prop = question && question.text.trim() ? question : null;
    const propId = prop ? prop.id : null;
    let q = "";
    if (prop) {
      if (askedId.current === propId) return;
      q = prop.text.trim();
      // A question from another page brings that page with it; one from the top bar on the chat page keeps the old one.
      if (prop.context && prop.context.view !== "ai" && prop.context.view !== "assistant") where.current = prop.context;
    } else {
      if (askedUrl.current) return;
      q = urlQuestion();
      if (!q) return;
    }
    // Sent on the next tick, the same way the saved conversation comes back.
    // If Kestrel is still busy, the question waits for the next free moment
    // instead of being dropped.
    let tries = 0;
    let timer: ReturnType<typeof setTimeout>;
    const run = () => {
      if (askRef.current(q)) {
        if (propId !== null) {
          askedId.current = propId;
          // If the address bar carries the same question, do not ask it twice.
          if (urlQuestion() === q) askedUrl.current = true;
        } else {
          askedUrl.current = true;
        }
        onAskedRef.current?.();
        return;
      }
      if (tries++ < 60) timer = setTimeout(run, 250);
    };
    timer = setTimeout(run, 0);
    return () => clearTimeout(timer);
  }, [loaded, question]);

  function grow(el: HTMLTextAreaElement) {
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 180)}px`;
  }

  function newChat() {
    where.current = place?.context ?? null;
    savedId.current = null;   // the next question starts a new saved conversation; the old one stays in Conversations
    setMsgs([]);
    setText("");
    setFiles([]);
    setWritingId(null);
    stick.current = true;
    input.current?.focus();
  }

  // The "/" menu: type a slash and the commands show up.
  const slashOpen = text.startsWith("/") && !text.includes(" ");
  const slashList = slashOpen ? COMMANDS.filter((c) => c.cmd.startsWith(text.toLowerCase())) : [];

  function pickCommand(cmd: string) {
    const found = COMMANDS.find((c) => c.cmd === cmd);
    setText("");
    if (found) ask(found.q);
  }

  // Voice input, when the browser has it (useSyncExternalStore prevents hydration mismatch).
  const canListen = useSyncExternalStore(
    () => () => {},
    () =>
      typeof window !== "undefined" &&
      !!((window as unknown as { SpeechRecognition?: unknown }).SpeechRecognition ||
         (window as unknown as { webkitSpeechRecognition?: unknown }).webkitSpeechRecognition),
    () => false,
  );

  function listen() {
    const SR = (window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    }).SpeechRecognition ?? (window as unknown as {
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    }).webkitSpeechRecognition;
    if (!SR) return;
    const rec = new SR();
    rec.lang = "en-GB";
    rec.interimResults = false;
    rec.onresult = (e: { results: ArrayLike<{ 0: { transcript: string } }> }) => {
      const said = e.results[0]?.[0]?.transcript ?? "";
      if (said) setText((t) => (t ? `${t} ${said}` : said));
    };
    rec.onend = () => setListening(false);
    setListening(true);
    rec.start();
  }

  const lastTurn = useMemo(() => [...msgs].reverse().find((m) => m.role === "bot" && m.turn)?.turn, [msgs]);
  const searches = useMemo(
    () => msgs.filter((m) => m.turn).flatMap((m) => m.turn!.receipts).slice(-8).reverse(),
    [msgs],
  );
  const lastFiles = useMemo(
    () => [...msgs].reverse().find((m) => m.role === "user" && m.files?.length)?.files ?? [],
    [msgs],
  );

  return (
    <div className={`${styles.page}${place ? ` ${styles.pagePanel}` : ""}`}>
      <div className={styles.body}>
        <main className={styles.main}>
          <div
            className={styles.thread}
            ref={thread}
            data-lenis-prevent
            onScroll={(e) => {
              const el = e.currentTarget;
              stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 90;
            }}
          >
            <div className={styles.threadInner}>
              {msgs.length === 0 ? (
                <div className={styles.empty}>
                  <div className={styles.emptyMark} aria-hidden="true"><KMark size={30} busy theme={theme} /></div>
                  <h1 className={styles.emptyTitle}>Ask Kestrel</h1>
                  <p className={styles.emptySub}>{place ? "About what is on this page. Kestrel reads it for you." : "Your leads, campaigns, replies and sending — one question away."}</p>
                  <div className={styles.starters}>
                    {(place ? place.starters ?? [] : STARTERS).map((s) => (
                      <button type="button" className={styles.starter} key={s.q} onClick={() => ask(s.q)}>
                        <span className={styles.starterQ}>{s.q}</span>
                        <span className={styles.starterHint}>{s.hint}</span>
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}

              {msgs.map((m) => {
                if (m.role === "user" && m.auto) return (
                  <div className={styles.msgAuto} key={m.id}>Not finished yet, so Kestrel kept working…</div>
                );
                if (m.role === "user") return (
                  <div className={styles.msgUser} key={m.id}>
                    <span>{m.text}</span>
                    {m.files?.length ? (
                      <span className={styles.msgFiles}>{m.files.join(" · ")}</span>
                    ) : null}
                  </div>
                );
                if (!m.turn) return null;
                return (
                  <div className={styles.msgBot} key={m.id}>
                    <div className={styles.botBody}>
                      <ThinkBlock m={m} theme={theme} writing={writingId === m.id} />
                      {m.phase === "answer" ? (
                        <>
                          <Receipts receipts={m.turn.receipts} />
                          {m.turn.answer ? (
                          <StreamAnswer
                            text={m.turn.answer}
                            live={m.live}
                            animate={writingId === m.id}
                            onDone={() => setWritingId((id) => (id === m.id ? null : id))}
                            onTick={() => toEnd()}
                          />
                          ) : null}
                          {m.actions?.length ? <ActionCards actions={m.actions} /> : null}
                          {m.error ? (
                            <div className={styles.stopped} role="alert">
                              <CircleAlert size={15} strokeWidth={2} aria-hidden="true" />
                              <span>{m.retryQ ? m.error.replace(/\s*Try again\.?$/i, "") : m.error}</span>
                              {m.retryQ ? (
                                <button
                                  type="button"
                                  className={styles.retryBtn}
                                  disabled={busy}
                                  onClick={() => {
                                    const i = msgs.findIndex((x) => x.id === m.id);
                                    const asked = i > 0 && msgs[i - 1].role === "user" ? msgs[i - 1].id : "";
                                    ask(m.retryQ!, [m.id, asked].filter(Boolean));
                                  }}
                                >
                                  <RotateCcw size={14} strokeWidth={2} aria-hidden="true" />
                                  <span>Try again</span>
                                </button>
                              ) : null}
                            </div>
                          ) : null}
                        </>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className={styles.composerWrap}>
            {slashList.length ? (
              <div className={styles.slashMenu}>
                {slashList.map((c) => (
                  <button type="button" className={styles.slashItem} key={c.cmd} onClick={() => pickCommand(c.cmd)}>
                    <span className={styles.slashCmd}>{c.cmd}</span>
                    <span className={styles.slashLabel}>{c.label}</span>
                  </button>
                ))}
              </div>
            ) : null}

            <form className={styles.composer} onSubmit={(e) => { e.preventDefault(); ask(text); }}>
              <textarea
                ref={input}
                className={styles.composerInput}
                rows={1}
                value={text}
                placeholder={place ? "Ask about this page…" : "Ask Kestrel anything, or type / for commands…"}
                aria-label="Ask Kestrel"
                onChange={(e) => { setText(e.target.value); grow(e.target); }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); ask(text); }
                }}
              />

              {files.length ? (
                <div className={styles.attached}>
                  {files.map((f) => (
                    <span className={styles.attachedChip} key={f}>
                      <span className={styles.attachedName}>{f}</span>
                      <button
                        type="button"
                        className={styles.attachedRemove}
                        aria-label={`Remove ${f}`}
                        onClick={() => setFiles((all) => all.filter((x) => x !== f))}
                      >
                        <Line name="close" />
                      </button>
                    </span>
                  ))}
                </div>
              ) : null}

              <div className={styles.composerBar}>
                <div className={styles.barLeft}>
                  <button
                    type="button"
                    className={styles.iconBtn}
                    aria-label="Attach a file"
                    title="Attach a file"
                    onClick={() => fileInput.current?.click()}
                  >
                    <Paperclip />
                  </button>
                  <input
                    ref={fileInput}
                    type="file"
                    multiple
                    className={styles.fileInput}
                    onChange={(e) => {
                      const names = Array.from(e.target.files ?? []).map((f) => f.name);
                      if (names.length) setFiles((all) => [...all, ...names]);
                      e.target.value = "";
                    }}
                  />
                  <button
                    type="button"
                    className={`${styles.iconBtn} ${listening ? styles.iconBtnLive : ""}`}
                    aria-label="Speak your question"
                    title={canListen ? "Speak your question" : "Voice input is not available in this browser"}
                    disabled={!canListen}
                    onClick={listen}
                  >
                    <Line name="mic" />
                  </button>
                </div>

                <div className={styles.barMid}>
                  <button type="button" className={styles.newChatBtn} onClick={newChat} disabled={!msgs.length || busy}>
                    <Line name="plus" />
                    <span>New chat</span>
                  </button>
                </div>

                <div className={styles.barRight}>
                  <button
                    type="button"
                    className={`${styles.ghostBtn} ${styles.railToggle}`}
                    onClick={() => setRailOpen(true)}
                    aria-label="Open context"
                  >
                    <Line name="sliders" />
                    <span className={styles.btnText}>Context</span>
                  </button>
                  <button type="submit" className={styles.send} disabled={!text.trim() || busy} aria-label="Send">
                    <ArrowUp />
                  </button>
                </div>
              </div>
            </form>
          </div>
        </main>

        {place ? null : <>
        {railOpen ? <div className={styles.scrim} onClick={() => setRailOpen(false)} aria-hidden="true" /> : null}
        <aside className={`${styles.rail} ${railOpen ? styles.railOpen : ""}`} aria-label="Context" data-lenis-prevent>
          <button type="button" className={styles.railClose} onClick={() => setRailOpen(false)} aria-label="Close context">
            <Line name="close" />
          </button>
          <div className={styles.railCard}>
            <h2 className={styles.railTitle}>{lastTurn ? lastTurn.context.title : "Context"}</h2>
            {lastTurn ? (
              <div className={styles.railRows}>
                {lastTurn.context.rows.map((r) => (
                  <div className={styles.railRow} key={r.label}>
                    <span className={styles.railLabel}>{r.label}</span>
                    <span className={styles.railValue}>{r.value}</span>
                  </div>
                ))}
                <div className={styles.railRow}>
                  <span className={styles.railLabel}>Model</span>
                  <span className={styles.railValue}>{lastTurn.ai || "Kestrel AI"}</span>
                </div>
                {lastFiles.length ? (
                  <div className={styles.railRow}>
                    <span className={styles.railLabel}>Attached</span>
                    <span className={styles.railValue}>{lastFiles.length}</span>
                  </div>
                ) : null}
              </div>
            ) : (
              <p className={styles.railNote}>Nothing yet. Ask a question and Kestrel shows what it opens.</p>
            )}
          </div>
          <div className={styles.railCard}>
            <h2 className={styles.railTitle}>Searches</h2>
            {searches.length ? (
              <div className={styles.railList}>
                {searches.map((r, i) => (
                  <div className={styles.railItem} key={`${r.id}-${i}`}>
                    <Line name={KIND_ICON[r.kind]} />
                    <span className={styles.railItemText}>{r.query}</span>
                    <b>{r.count}</b>
                  </div>
                ))}
              </div>
            ) : (
              <p className={styles.railNote}>No searches yet.</p>
            )}
          </div>
        </aside>
        </>}
      </div>
    </div>
  );
}

// A tiny shape for the browser's speech API, so the file needs no extra types.
type SpeechRecognitionLike = {
  lang: string;
  interimResults: boolean;
  onresult: ((e: { results: ArrayLike<{ 0: { transcript: string } }> }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
};
