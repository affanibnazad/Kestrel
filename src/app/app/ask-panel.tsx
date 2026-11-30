"use client";

import { useEffect, useRef } from "react";
import AiChat, { type ChatPlace, type ChatQuestion } from "./assistant-chat";

// Kestrel AI on the page you are on: a panel on the right, so the answer comes where the question was asked.
// It has its own conversation for each place (Lead Brain, each lead) and always sends that place's context.
// Same look as the lead panel. Escape closes only this panel (a lead panel under it stays open).
export type AskPlace = ChatPlace & { title: string };

export default function AskPanel({ place, question, onAsked, onClose }: {
  place: AskPlace;
  question?: ChatQuestion | null;
  onAsked?: () => void;
  onClose: () => void;
}) {
  const box = useRef<HTMLElement>(null);
  const close = useRef(onClose);
  useEffect(() => { close.current = onClose; }, [onClose]);
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    box.current?.focus();
    // Capture: runs before the lead panel's own Escape, and stops it, so only the top panel closes.
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopImmediatePropagation();
      close.current();
    };
    window.addEventListener("keydown", key, true);
    return () => { window.removeEventListener("keydown", key, true); before?.focus?.(); };
  }, []);
  return (
    <div className="drawer-wrap" onClick={onClose}>
      <aside ref={box} tabIndex={-1} className="drawer ask-drawer" role="dialog" aria-modal="true" aria-label={`Ask Kestrel AI about ${place.title}`} onClick={(e) => e.stopPropagation()}>
        <header className="dr-head ask-head">
          <div>
            <h2>Ask Kestrel AI</h2>
            <p>{place.title}</p>
          </div>
          <button type="button" className="dr-x" aria-label="Close" onClick={onClose}>×</button>
        </header>
        <div className="ask-body">
          <AiChat key={place.key} place={place} question={question} onAsked={onAsked} />
        </div>
      </aside>
    </div>
  );
}
