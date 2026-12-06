"use client";

import { RefreshCw } from "lucide-react";
import { formatRate } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { useShell } from "./shell-context";
import styles from "./rate-chip.module.css";

/** Píldora compacta con la tasa del día (barra móvil). */
export function RateChip() {
  const { info, openRate } = useShell();
  return (
    <button type="button" className={styles.chip} onClick={openRate} aria-label="Tasa del día">
      {info.autoRate.enabled && <span className={styles.dot} aria-hidden />}
      <span className={styles.label}>Bs</span>
      <span className="num">{formatRate(info.rate)}</span>
    </button>
  );
}

/** Botón con contorno para el encabezado de escritorio. */
export function RateButton() {
  const { info, openRate } = useShell();
  return (
    <Button variant="outline" icon={<RefreshCw />} onClick={openRate}>
      Tasa Bs {formatRate(info.rate)}
    </Button>
  );
}
