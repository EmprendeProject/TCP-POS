"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { cx } from "@/lib/cx";
import styles from "./sheet.module.css";

type Phase = "closed" | "open" | "closing";

/**
 * Hoja inferior en móvil, diálogo centrado en tablet/escritorio.
 */
export function Sheet({
  open,
  onClose,
  title,
  description,
  headerStart,
  children,
  footer,
  size = "md",
  tone = "white",
  dismissible = true,
}: {
  open: boolean;
  onClose: () => void;
  title?: ReactNode;
  description?: ReactNode;
  headerStart?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  size?: "md" | "lg";
  tone?: "white" | "gray";
  dismissible?: boolean;
}) {
  const [mounted, setMounted] = useState(false);
  const [phase, setPhase] = useState<Phase>(open ? "open" : "closed");
  const panelRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => setMounted(true), []);

  useEffect(() => {
    if (open) setPhase("open");
    else setPhase((p) => (p === "open" ? "closing" : p));
  }, [open]);

  useEffect(() => {
    if (phase !== "closing") return;
    const t = window.setTimeout(() => setPhase("closed"), 220);
    return () => window.clearTimeout(t);
  }, [phase]);

  useEffect(() => {
    if (phase === "closed") return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, [phase]);

  useEffect(() => {
    if (!open) return;
    panelRef.current?.focus({ preventScroll: true });
    if (!dismissible) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCloseRef.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, dismissible]);

  if (!mounted || phase === "closed") return null;

  return createPortal(
    <div className={cx(styles.root, phase === "closing" && styles.closing)}>
      <div className={styles.overlay} onClick={dismissible ? onClose : undefined} aria-hidden />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={typeof title === "string" ? title : undefined}
        tabIndex={-1}
        className={cx(styles.panel, styles[size], styles[tone])}
      >
        <div className={styles.handle} aria-hidden />
        {(title || headerStart || dismissible) && (
          <div className={styles.header}>
            {headerStart}
            <div className={styles.titles}>
              {title && <h2 className={styles.title}>{title}</h2>}
              {description && <p className={styles.description}>{description}</p>}
            </div>
            {dismissible && (
              <button type="button" className={styles.close} onClick={onClose} aria-label="Cerrar">
                <X />
              </button>
            )}
          </div>
        )}
        <div className={styles.body}>{children}</div>
        {footer && <div className={styles.footer}>{footer}</div>}
      </div>
    </div>,
    document.body
  );
}
