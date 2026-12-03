"use client";

import React, { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { X as CloseIcon } from "lucide-react";
import { Button } from "./button";

export interface SidePanelProps {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  className?: string;
}

export const SidePanel: React.FC<SidePanelProps> = ({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  className = "",
}) => {
  const box = useRef<HTMLElement>(null);
  const close = useRef(onClose);
  useEffect(() => { close.current = onClose; }, [onClose]);
  // Escape closes; focus moves into the pop-up and goes back where it was.
  useEffect(() => {
    if (!open) return;
    const before = document.activeElement as HTMLElement | null;
    box.current?.focus();
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") close.current(); };
    window.addEventListener("keydown", key);
    return () => { window.removeEventListener("keydown", key); before?.focus?.(); };
  }, [open]);
  if (!open || typeof document === "undefined") return null;

  // A centred pop-up (Affan, 3 Dec: like Claude's settings dialogs, not a panel from the right), drawn on <body>.
  return createPortal(
    <>
      <div className="u-side-panel-overlay" onClick={onClose} aria-hidden="true" />
      <aside
        ref={box}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={["u-side-panel", className].filter(Boolean).join(" ")}
      >
        <header className="u-side-panel-header">
          <div>
            <h2 className="u-side-panel-title">{title}</h2>
            {description && <p className="u-side-panel-desc" style={{ margin: "4px 0 0", fontSize: "var(--u-font-14)" }}>{description}</p>}
          </div>
          <Button
            variant="icon"
            onClick={onClose}
            aria-label="Close panel"
            type="button"
          >
            <CloseIcon size={18} strokeWidth={1.5} />
          </Button>
        </header>
        <div className="u-side-panel-body">{children}</div>
        {footer && <footer className="u-side-panel-footer">{footer}</footer>}
      </aside>
    </>,
    document.body,
  );
};
