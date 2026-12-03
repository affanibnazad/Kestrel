"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";

// Owner U4 (Affan, 3 Dec): one centred pop-up for every Owner form (Change plan, offers, creators).
// Escape or a click outside closes it; focus moves into it when it opens. It is drawn at the top of the page (a portal),
// so nothing on the page (like the trial banner) shows above it; the ow-page wrapper keeps the Owner colours.
export function OwModal({ label, title, sub, onClose, children, wide = false, xl = false }: {
  label: string; title: ReactNode; sub?: ReactNode; onClose: () => void; children: ReactNode; wide?: boolean; xl?: boolean;
}) {
  const box = useRef<HTMLElement>(null);
  const close = useRef(onClose);
  useEffect(() => { close.current = onClose; }, [onClose]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") close.current(); };
    window.addEventListener("keydown", onKey);
    // A big read-first pop-up (xl) takes focus itself, so it opens at the top and not at a form field near the bottom.
    (xl ? box.current : box.current?.querySelector<HTMLElement>("input, select, textarea, button:not(.ow-ib)"))?.focus();
    return () => window.removeEventListener("keydown", onKey);
  }, [xl]);
  return createPortal(
    <div className="ow-page ow-portal"><div className="ow-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <section ref={box} className={`ow-modal${wide ? " wide" : ""}${xl ? " xl" : ""}`} role="dialog" aria-modal="true" aria-label={label} tabIndex={-1}>
        <div className="ow-ph">
          <h2>{title}</h2>
          <button type="button" className="ow-ib" aria-label="Close" onClick={onClose}><X size={16} aria-hidden="true" /></button>
        </div>
        {sub ? <p className="ow-note ow-msub">{sub}</p> : null}
        {children}
      </section>
    </div></div>,
    document.body,
  );
}
