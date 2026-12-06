"use client";

import { useCallback, useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import { ArrowLeftRight, Check, Coins, Landmark, RefreshCw } from "lucide-react";
import {
  fetchLiveRatesAction,
  updateAutoRateConfigAction,
  updateRateAction,
  type RatePreset,
} from "@/features/settings/actions";
import {
  AUTO_RATE_INTERVALS,
  type AutoRateConfig,
  type AutoRateInterval,
  type AutoRateSource,
  type LiveRates,
} from "@/features/settings/rates";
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

function formatInterval(minutes: AutoRateInterval): string {
  return minutes === 60 ? "1 h" : `${minutes} min`;
}

export function RateSheet({
  open,
  onClose,
  rate,
  updatedAt,
  autoRate,
  canEdit,
}: {
  open: boolean;
  onClose: () => void;
  rate: number;
  updatedAt: string | null;
  autoRate: AutoRateConfig;
  canEdit: boolean;
}) {
  const toast = useToast();
  const [value, setValue] = useState("");
  const [error, setError] = useState<string>();
  const [live, setLive] = useState<LiveRates | null>(null);
  const [liveError, setLiveError] = useState<string>();
  const [loadingLive, setLoadingLive] = useState(false);
  const [savingPreset, setSavingPreset] = useState<RatePreset | null>(null);
  const [autoDraft, setAutoDraft] = useState<AutoRateConfig>(autoRate);
  const [savingAuto, setSavingAuto] = useState(false);
  const [, startSaving] = useTransition();
  const reqId = useRef(0);
  const latestRate = useRef(rate);
  latestRate.current = rate;
  const latestAuto = useRef(autoRate);
  latestAuto.current = autoRate;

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
    setAutoDraft(latestAuto.current);
    setError(undefined);
    setSavingPreset(null);
    setSavingAuto(false);
    void loadLiveRates();
  }, [open, loadLiveRates]);

  function commitRate(parsed: number, preset: RatePreset) {
    if (!canEdit) return;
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
    if (!canEdit) return;
    const parsed = parseNumber(value);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      setError("Ingresa una tasa válida, por ejemplo 36,50");
      return;
    }
    commitRate(parsed, "manual");
  }

  function applyQuick(preset: "bcv" | "usdt", nextRate: number) {
    if (!canEdit) return;
    setValue(formatRate(nextRate));
    commitRate(nextRate, preset);
  }

  function saveAutoConfig(next: AutoRateConfig) {
    if (!canEdit) return;
    const prev = autoDraft;
    setAutoDraft(next);
    setSavingAuto(true);
    startSaving(async () => {
      try {
        const res = await updateAutoRateConfigAction(next);
        if (res.error) {
          setAutoDraft(prev);
          toast.error(res.error);
          return;
        }
        if (res.syncedRate) {
          setValue(formatRate(res.syncedRate));
          toast.success(`Auto-tasa activa (${next.source.toUpperCase()}): Bs ${formatRate(res.syncedRate)}`);
        } else if (next.enabled) {
          toast.success(`Actualización automática: ${next.source.toUpperCase()} cada ${formatInterval(next.intervalMinutes)}`);
        } else {
          toast.info("Actualización automática pausada.");
        }
      } catch {
        setAutoDraft(prev);
        toast.error("No se pudo guardar la configuración automática.");
      } finally {
        setSavingAuto(false);
      }
    });
  }

  const busy = savingPreset !== null || savingAuto;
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
        canEdit ? (
          <Button block size="lg" loading={savingPreset === "manual"} disabled={busy} onClick={saveManual}>
            Guardar tasa manual
          </Button>
        ) : undefined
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
          canEdit={canEdit}
          disabled={!canEdit || busy || bcvRate === null}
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
          canEdit={canEdit}
          disabled={!canEdit || busy || usdtRate === null}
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

      <div className={styles.autoBox}>
        <div className={styles.autoTop}>
          <div className={styles.autoInfo}>
            <span className={styles.autoTitle}>
              {autoDraft.enabled && <span className={styles.autoDot} aria-hidden />}
              Actualización automática
            </span>
            <span className={styles.autoSub}>
              {autoDraft.enabled
                ? `Sigue ${autoDraft.source === "bcv" ? "Dólar BCV" : "USDT P2P"} cada ${formatInterval(autoDraft.intervalMinutes)}`
                : "Pausada · la tasa solo cambia cuando la guardes"}
            </span>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={autoDraft.enabled}
            aria-label="Activar actualización automática de tasa"
            className={cx(styles.switch, autoDraft.enabled && styles.switchOn)}
            disabled={!canEdit || busy}
            onClick={() => saveAutoConfig({ ...autoDraft, enabled: !autoDraft.enabled })}
          >
            <span className={styles.switchThumb} />
          </button>
        </div>

        {autoDraft.enabled && canEdit && (
          <div className={styles.autoControls}>
            <div className={styles.autoRow}>
              <span className={styles.autoRowLabel}>Seguir</span>
              <div className={styles.segGroup} role="radiogroup" aria-label="Fuente automática">
                {(
                  [
                    { value: "bcv", label: "BCV oficial" },
                    { value: "usdt", label: "USDT P2P" },
                  ] as Array<{ value: AutoRateSource; label: string }>
                ).map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    role="radio"
                    aria-checked={autoDraft.source === opt.value}
                    className={cx(styles.segBtn, autoDraft.source === opt.value && styles.segBtnActive)}
                    disabled={busy}
                    onClick={() => saveAutoConfig({ ...autoDraft, source: opt.value })}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className={styles.autoRow}>
              <span className={styles.autoRowLabel}>Cada</span>
              <div className={styles.segGroup} role="radiogroup" aria-label="Intervalo de actualización">
                {AUTO_RATE_INTERVALS.map((mins) => (
                  <button
                    key={mins}
                    type="button"
                    role="radio"
                    aria-checked={autoDraft.intervalMinutes === mins}
                    className={cx(styles.segBtn, autoDraft.intervalMinutes === mins && styles.segBtnActive)}
                    disabled={busy}
                    onClick={() => saveAutoConfig({ ...autoDraft, intervalMinutes: mins })}
                  >
                    {formatInterval(mins)}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>

      {canEdit ? (
        <>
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
            hint="Al guardar una tasa manual se pausa la actualización automática."
          />
        </>
      ) : (
        <p className={styles.readonlyNote}>Solo administradores o gerentes pueden modificar la tasa del día.</p>
      )}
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
  canEdit,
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
  canEdit: boolean;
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
            <span className={styles.cardHint}>
              {active ? "Tasa aplicada" : canEdit ? "Tocar para aplicar" : "Solo consulta"}
            </span>
          </>
        ) : (
          <span className={styles.cardEmpty}>No disponible</span>
        )}
      </div>
    </button>
  );
}
