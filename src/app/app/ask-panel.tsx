"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import AiChat, { type ChatPlace, type ChatQuestion } from "./assistant-chat";

// Kestrel AI on the page you are on: a column on the right that slides in and pushes the page over (nothing
// covers the page). It has its own conversation for each place (a page, a campaign, a reply, a lead, Lead Brain),
// follows you when you open something else, and always sends that place's context.
// Drag its left edge (or use the arrow keys on it) to make it wider or narrower; the width is kept in this browser.
export type AskPlace = ChatPlace & { title: string };

const WIDTH_KEY = "kestrel-ai-dock-width";
const MIN_W = 300;
const MAX_W = 640;
const DEFAULT_W = 360;
const fit = (w: number) => Math.round(Math.min(MAX_W, Math.max(MIN_W, w)));

export default function AskPanel({ place, question, onAsked, onClose }: {
  place: AskPlace;
  question?: ChatQuestion | null;
  onAsked?: () => void;
  onClose: () => void;
}) {
  const [width, setWidth] = useState(DEFAULT_W);
  const drag = useRef<{ x: number; w: number } | null>(null);

  // The saved width comes back after the first paint (the server has no browser storage).
  useEffect(() => {
    const t = setTimeout(() => {
      try { const w = Number(localStorage.getItem(WIDTH_KEY)); if (w) setWidth(fit(w)); } catch { /* private window */ }
    }, 0);
    return () => clearTimeout(t);
  }, []);
  const save = (w: number) => { try { localStorage.setItem(WIDTH_KEY, String(w)); } catch { /* private window */ } };

  return (
    <aside className="ask-dock" aria-label={`Kestrel AI about ${place.title}`} style={{ "--ask-w": `${width}px` } as CSSProperties}>
      <div
        className="ask-resize"
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize Kestrel AI"
        aria-valuemin={MIN_W}
        aria-valuemax={MAX_W}
        aria-valuenow={width}
        tabIndex={0}
        onPointerDown={(e) => {
          e.preventDefault();
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = { x: e.clientX, w: width };
          document.documentElement.classList.add("ask-resizing");
        }}
        onPointerMove={(e) => {
          if (!drag.current) return;
          // The column is on the right: dragging the edge to the left makes it wider.
          setWidth(fit(drag.current.w + drag.current.x - e.clientX));
        }}
        onPointerUp={() => {
          if (!drag.current) return;
          drag.current = null;
          document.documentElement.classList.remove("ask-resizing");
          save(width);
        }}
        onDoubleClick={() => { setWidth(DEFAULT_W); save(DEFAULT_W); }}
        onKeyDown={(e) => {
          if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
          e.preventDefault();
          const w = fit(width + (e.key === "ArrowLeft" ? 20 : -20));
          setWidth(w);
          save(w);
        }}
      />
      <header className="ask-head">
        <div>
          <h2>Kestrel AI</h2>
          <p>{place.title}</p>
        </div>
        <button type="button" className="dr-x" aria-label="Close Kestrel AI" onClick={onClose}>×</button>
      </header>
      <div className="ask-body">
        <AiChat key={place.key} place={place} question={question} onAsked={onAsked} />
      </div>
    </aside>
  );
}
