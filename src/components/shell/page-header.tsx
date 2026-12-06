"use client";

import type { ReactNode } from "react";
import { LayoutGrid } from "lucide-react";
import { cx } from "@/lib/cx";
import { IconButton } from "@/components/ui/icon-button";
import { useShell } from "./shell-context";
import styles from "./page-header.module.css";

/**
 * Móvil: [menú] [píldora con el nombre de la página] [acción].
 * Escritorio: título grande a la izquierda y acciones a la derecha.
 */
export function PageHeader({
  title,
  pill,
  pillCount,
  eyebrow,
  right,
  actions,
  showTitleOnMobile,
}: {
  title: ReactNode;
  pill?: ReactNode;
  pillCount?: number;
  eyebrow?: ReactNode;
  right?: ReactNode;
  actions?: ReactNode;
  showTitleOnMobile?: boolean;
}) {
  const { openMenu } = useShell();
  const hasCount = typeof pillCount === "number";

  return (
    <header className={cx(styles.header, showTitleOnMobile && styles.mobileTitle)}>
      <div className={styles.bar}>
        <IconButton label="Menú" onClick={openMenu}>
          <LayoutGrid />
        </IconButton>
        <div className={cx(styles.pill, hasCount && styles.pillLime)}>
          {pill ?? title}
          {hasCount && <span className={styles.count}>{pillCount}</span>}
        </div>
        <div className={styles.slot}>{right}</div>
      </div>

      <div className={styles.titleRow}>
        <div className={styles.titles}>
          {eyebrow && <p className={styles.eyebrow}>{eyebrow}</p>}
          <h1 className={styles.title}>{title}</h1>
        </div>
        {actions && <div className={styles.actions}>{actions}</div>}
      </div>
    </header>
  );
}
