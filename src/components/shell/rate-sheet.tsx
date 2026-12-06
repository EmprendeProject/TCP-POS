"use client";

import { useCallback, useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import { ArrowLeftRight, Check, Coins, Landmark, RefreshCw } from "lucide-react";
import { fetchLiveRatesAction, updateRateAction, type RatePreset } from "@/features/settings/actions";
import type { LiveRates } from "@/features/settings/rates";
import { cx } from "@/lib/cx";
import { formatDay, formatRate, formatTime, round2 } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { NumberField, parseNumber } from "@/components/ui/field";
import { Pill, type PillTone } from "@/components/ui/pill";
import { Sheet } from "@/components/ui/sheet";
import { useToast } from "@/components/ui/toast";
import styles from "./rate-sheet.module.css";

function formatGap(pct: number): string {
  const rounded = Math.round(pct * 10) / 10;
  if (Math.abs(rounded) < 0.05) return "0,0%";
  const sign = rounded > 0 ? "+" : "−";
  return `${sign}${Math.abs(rounded).toFixed(1).replace(".", ",")}%`;
}

function gapTone(pct: number): PillTone {
  if (Math.abs(pct) < 1) return "green";
  if (pct < 0) return "blue";
  if (pct >= 20) return "coral";
  return "amber";
}

function isSameRate(a: number, b: number): boolean {
  return a > 0 && b > 0 && Math.abs(a - b) < 0.005;
}

export function RateSheet({
  open,
  onClose,
  rate,
  updatedAt,
}: {
  open: boolean;
  onClose: () => void;
  rate: number;
  updatedAt: string | null;
}) {
  const toast = useToast();
  const [value, setValue] = useState("");
  const [error, setError] = useState<string>();
  const [live, setLive] = useState<LiveRates | null>(null);
  const [liveError, setLiveError] = useState<string>();
  const [loadingLive, setLoadingLive] = useState(false);
  const [savingPreset, setSavingPreset] = useState<RatePreset | null>(null);
  const [, startSaving] = useTransition();
  const reqId = useRef(0);
  const latestRate = useRef(rate);
  latestRate.current = rate;

  const loadLiveRates = useCallback(async () => {
    const id = ++reqId.current;
    setLoadingLive(true);
    setLiveError(undefined);
    try {
      const res = await fetchLiveRatesAction();
      if (id !== reqId.current) return;
      if (res.data) setLive(res.data);
      if (res.error) setLiveError(res.error);
    } catch {
      if (id !== reqId.current) return;
      setLiveError("No se pudieron consultar las tasas en este momento.");
    } finally {
      if (id === reqId.current) setLoadingLive(false);
    }
  }, []);

  useEffect(() => {
    if (!open) {
      reqId.current += 1;
      return;
    }
    setValue(latestRate.current > 0 ? formatRate(latestRate.current) : "");
    setError(undefined);
    setSavingPreset(null);
    void loadLiveRates();
  }, [open, loadLiveRates]);

  function commitRate(parsed: number, preset: RatePreset) {
    setError(undefined);
    setSavingPreset(preset);
    startSaving(async () => {
      try {
        const res = await updateRateAction(parsed, preset);
        if (res.error) {
          setError(res.error);
          setSavingPreset(null);
          return;
        }
        const label = preset === "bcv" ? "Tasa BCV aplicada" : preset === "usdt" ? "Tasa USDT aplicada" : "Tasa actualizada";
        toast.success(`${label}: Bs ${formatRate(parsed)}`);
        setSavingPreset(null);
        onClose();
      } catch {
        setError("No se pudo guardar la tasa. Intenta de nuevo.");
        setSavingPreset(null);
      }
    });
  }

  function saveManual() {
    const parsed = parseNumber(value);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      setError("Ingresa una tasa válida, por ejemplo 36,50");
      return;
    }
    commitRate(parsed, "manual");
  }

  function applyQuick(preset: "bcv" | "usdt", nextRate: number) {
    setValue(formatRate(nextRate));
    commitRate(nextRate, preset);
  }

  const busy = savingPreset !== null;
  const bcvRate = live?.bcv?.rate ?? null;
  const usdtRate = live?.usdt?.rate ?? null;
  const bcvActive = bcvRate !== null && isSameRate(bcvRate, rate);
  const usdtActive = usdtRate !== null && isSameRate(usdtRate, rate);
  const gapDiffBs = bcvRate !== null && usdtRate !== null ? round2(usdtRate - bcvRate) : null;

  return (
    <Sheet
      open={open}
      onClose={onClose}
      dismissible={!busy}
      title="Tasa del día"
      description={updatedAt ? `Última actualización: ${formatDay(updatedAt)}, ${formatTime(updatedAt)}` : "Bolívares por cada dólar"}
      footer={
        <Button block size="lg" loading={savingPreset === "manual"} disabled={busy} onClick={saveManual}>
          Guardar tasa
        </Button>
      }
    >
      <div className={styles.liveHeader}>
        <span className={styles.sectionLabel}>Tasas en vivo</span>
        <button
          type="button"
          className={styles.refreshBtn}
          onClick={() => void loadLiveRates()}
          disabled={loadingLive || busy}
          aria-label="Actualizar referencias en vivo"
        >
          <RefreshCw className={cx(loadingLive && styles.spin)} aria-hidden />
          {loadingLive ? "Consultando…" : "Actualizar"}
        </button>
      </div>

      <div className={styles.cards}>
        <RateQuickCard
          title="Dólar BCV"
          subtitle="Oficial"
          icon={<Landmark aria-hidden />}
          rate={bcvRate}
          loading={loadingLive && bcvRate === null}
          saving={savingPreset === "bcv"}
          active={bcvActive}
          disabled={busy || bcvRate === null}
          onSelect={() => bcvRate !== null && applyQuick("bcv", bcvRate)}
        />
        <RateQuickCard
          title="USDT"
          subtitle="Binance P2P"
          icon={<Coins aria-hidden />}
          rate={usdtRate}
          loading={loadingLive && usdtRate === null}
          saving={savingPreset === "usdt"}
          active={usdtActive}
          disabled={busy || usdtRate === null}
          onSelect={() => usdtRate !== null && applyQuick("usdt", usdtRate)}
        />
      </div>

      {live?.gapPct !== null && live?.gapPct !== undefined && (
        <div className={styles.gapRow}>
          <span className={styles.gapLabel}>
            <ArrowLeftRight aria-hidden />
            Brecha USDT vs BCV
          </span>
          <span className={styles.gapValues}>
            {gapDiffBs !== null && (
              <span className={cx(styles.gapDiff, "num")}>
                {gapDiffBs >= 0 ? "+" : "−"}Bs {formatRate(Math.abs(gapDiffBs))}
              </span>
            )}
            <Pill tone={gapTone(live.gapPct)} size="md">
              {formatGap(live.gapPct)}
            </Pill>
          </span>
        </div>
      )}

      {liveError && !loadingLive && (
        <div className={styles.liveNotice} role="status">
          <span>{liveError}</span>
          <button type="button" className={styles.retryLink} onClick={() => void loadLiveRates()} disabled={busy}>
            Reintentar
          </button>
        </div>
      )}

      <div className={styles.divider}>O ingresa una tasa manual</div>

      <NumberField
        label="1 USD equivale a"
        prefix="Bs"
        inputSize="lg"
        value={value}
        disabled={busy}
        onChange={(e) => {
          setValue(e.target.value);
          setError(undefined);
        }}
        onKeyDown={(e) => e.key === "Enter" && !busy && saveManual()}
        error={error}
        hint="Se usa para mostrar precios en bolívares y registrar cobros en Bs."
      />
    </Sheet>
  );
}

function RateQuickCard({
  title,
  subtitle,
  icon,
  rate,
  loading,
  saving,
  active,
  disabled,
  onSelect,
}: {
  title: string;
  subtitle: string;
  icon: ReactNode;
  rate: number | null;
  loading: boolean;
  saving: boolean;
  active: boolean;
  disabled: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      className={cx(styles.card, active && styles.cardActive, !loading && rate === null && styles.cardMuted)}
      disabled={disabled}
      onClick={onSelect}
      aria-busy={saving || loading || undefined}
    >
      <div className={styles.cardTop}>
        <span className={styles.cardIcon}>{icon}</span>
        {saving ? (
          <span className={styles.cardSpinner} aria-hidden />
        ) : active ? (
          <Pill tone="lime" icon={<Check aria-hidden />}>
            Activa
          </Pill>
        ) : null}
      </div>

      <div className={styles.cardBody}>
        <span className={styles.cardTitle}>
          {title} · {subtitle}
        </span>
        {loading ? (
          <span className={styles.skeleton} aria-label={`Cargando ${title}`} />
        ) : rate !== null ? (
          <>
            <span className={cx(styles.cardRate, "num")}>Bs {formatRate(rate)}</span>
            <span className={styles.cardHint}>{active ? "Tasa aplicada" : "Tocar para aplicar"}</span>
          </>
        ) : (
          <span className={styles.cardEmpty}>No disponible</span>
        )}
      </div>
    </button>
  );
}
