"use client";

import { useState, useTransition } from "react";
import { Banknote, Check, History, Lock, LockOpen, Receipt, TriangleAlert } from "lucide-react";
import { cx } from "@/lib/cx";
import { formatDay, formatMoney, formatTime, formatUSD, formatVES, round2 } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { NumberField, TextField, parseNumber } from "@/components/ui/field";
import { Pill, type PillTone } from "@/components/ui/pill";
import { Sheet } from "@/components/ui/sheet";
import { useToast } from "@/components/ui/toast";
import { PageHeader } from "@/components/shell/page-header";
import { closeCashAction, openCashAction, type CloseResult } from "./actions";
import type { CashData, ClosedSession } from "./queries";
import styles from "./cash.module.css";

/** Diferencia de arqueo → texto y color. */
function diffInfo(diff: number, currency: "USD" | "VES"): { label: string; tone: PillTone } {
  const tolerance = currency === "USD" ? 0.009 : 0.5;
  if (Math.abs(diff) <= tolerance) return { label: "Cuadra", tone: "green" };
  const amount = formatMoney(Math.abs(diff), currency);
  return diff < 0 ? { label: `Faltan ${amount}`, tone: "coral" } : { label: `Sobran ${amount}`, tone: "amber" };
}

function toAmount(text: string): number {
  const n = parseNumber(text);
  return Number.isFinite(n) ? n : 0;
}

export function CashView({ data, rate }: { data: CashData; rate: number }) {
  const [closeOpen, setCloseOpen] = useState(false);
  const [result, setResult] = useState<CloseResult["result"] | null>(null);
  const [resultOpen, setResultOpen] = useState(false);

  return (
    <>
      <PageHeader
        title="Caja"
        actions={
          data.session ? (
            <Button variant="dark" icon={<Lock />} onClick={() => setCloseOpen(true)}>
              Cerrar caja
            </Button>
          ) : null
        }
      />

      {data.session ? <OpenState data={data} onClose={() => setCloseOpen(true)} /> : <ClosedState data={data} rate={rate} />}

      {data.session && (
        <CloseSheet
          open={closeOpen}
          onClose={() => setCloseOpen(false)}
          expectedUsd={data.expectedUsd}
          expectedVes={data.expectedVes}
          onClosed={(r) => {
            setCloseOpen(false);
            setResult(r);
            setResultOpen(true);
          }}
        />
      )}

      <Sheet
        open={resultOpen}
        onClose={() => setResultOpen(false)}
        footer={
          <Button block size="lg" onClick={() => setResultOpen(false)}>
            Listo
          </Button>
        }
      >
        {result && <CloseSummary result={result} />}
      </Sheet>
    </>
  );
}

/* ---------------------------------------------------------------------------------- */

function ClosedState({ data, rate }: { data: CashData; rate: number }) {
  const toast = useToast();
  const [usd, setUsd] = useState("");
  const [ves, setVes] = useState("");
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string>();
  const [pending, startTransition] = useTransition();

  function open() {
    const openingUsd = toAmount(usd);
    const openingVes = toAmount(ves);
    if (openingUsd < 0 || openingVes < 0) {
      setError("Los montos no pueden ser negativos.");
      return;
    }
    setError(undefined);
    startTransition(async () => {
      const res = await openCashAction({ openingUsd, openingVes, notes });
      if (res.error) {
        setError(res.error);
        return;
      }
      toast.success("Caja abierta. ¡Buenas ventas!");
    });
  }

  const vesUsd = rate > 0 ? toAmount(ves) / rate : 0;

  return (
    <div className={styles.grid}>
      <Card tone="dark" className={styles.closedHero}>
        <span className={styles.heroIcon}>
          <Lock />
        </span>
        <p className={styles.heroTitle}>La caja está cerrada</p>
        <p className={styles.heroText}>
          Cuenta el efectivo que hay en la gaveta y regístralo como fondo inicial. Si empiezas sin efectivo, deja los montos en cero.
        </p>
      </Card>

      <Card className={styles.openForm}>
        <CardHeader title="Fondo inicial" description="Efectivo con el que empieza el turno." />
        <div className={styles.fields}>
          <NumberField
            label="Dólares en efectivo"
            prefix="$"
            inputSize="lg"
            placeholder="0,00"
            value={usd}
            onChange={(e) => setUsd(e.target.value)}
          />
          <NumberField
            label="Bolívares en efectivo"
            prefix="Bs"
            inputSize="lg"
            placeholder="0,00"
            value={ves}
            onChange={(e) => setVes(e.target.value)}
            hint={vesUsd > 0 ? `≈ ${formatUSD(vesUsd)}` : undefined}
          />
          <TextField label="Nota (opcional)" placeholder="Ej. turno mañana" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={300} />
          {error && <p className={styles.error}>{error}</p>}
          <Button size="lg" block icon={<LockOpen />} loading={pending} onClick={open}>
            Abrir caja
          </Button>
        </div>
      </Card>

      <Card className={styles.historyCard}>
        <CardHeader title="Cierres recientes" description="Resultado del arqueo de cada turno." />
        <HistoryList history={data.history} />
      </Card>
    </div>
  );
}

function HistoryList({ history }: { history: ClosedSession[] }) {
  if (history.length === 0) {
    return <EmptyState compact icon={<History />} title="Sin cierres todavía" description="Aquí verás cada turno al cerrarlo." />;
  }
  return (
    <ul className={styles.history}>
      {history.map((h) => {
        const usd = diffInfo(h.diffUsd, "USD");
        const ves = diffInfo(h.diffVes, "VES");
        const ok = usd.tone === "green" && ves.tone === "green";
        return (
          <li key={h.id}>
            <div className={styles.historyMain}>
              <p className={styles.historyDay}>{formatDay(h.openedAt)}</p>
              <p className={cx(styles.historyMeta, "num")}>
                {formatTime(h.openedAt)} – {h.closedAt ? formatTime(h.closedAt) : "—"} · Contado {formatUSD(h.countedUsd)} + {formatVES(h.countedVes)}
              </p>
            </div>
            <div className={styles.historyPills}>
              {ok ? (
                <Pill tone="green">Cuadrada</Pill>
              ) : (
                <>
                  {usd.tone !== "green" && <Pill tone={usd.tone}>{usd.label}</Pill>}
                  {ves.tone !== "green" && <Pill tone={ves.tone}>{ves.label}</Pill>}
                </>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

/* ---------------------------------------------------------------------------------- */

function OpenState({ data, onClose }: { data: CashData; onClose: () => void }) {
  const session = data.session!;
  return (
    <div className={styles.grid}>
      <Card className={styles.summary}>
        <div className={styles.summaryTop}>
          <Pill tone="lime" size="md" dot>
            Abierta
          </Pill>
          <span className={styles.summaryMeta}>
            desde las {formatTime(session.openedAt)}
            {data.registerName ? ` · ${data.registerName}` : ""}
          </span>
        </div>
        <p className={styles.bigLabel}>Ventas del turno</p>
        <p className={cx(styles.bigValue, "num")}>{formatUSD(data.salesTotalUsd)}</p>
        <p className={styles.bigSub}>
          {formatVES(data.salesTotalVes)} · {data.salesCount} {data.salesCount === 1 ? "ticket" : "tickets"}
        </p>
        <div className={styles.openingRow}>
          <div>
            <span>Fondo en dólares</span>
            <strong className="num">{formatUSD(session.openingUsd)}</strong>
          </div>
          <div>
            <span>Fondo en bolívares</span>
            <strong className="num">{formatVES(session.openingVes)}</strong>
          </div>
        </div>
      </Card>

      <Card tone="dark" className={styles.expected}>
        <p className={styles.expectedLabel}>Efectivo esperado en la gaveta</p>
        <p className={cx(styles.expectedValue, "num")}>{formatUSD(data.expectedUsd)}</p>
        <p className={cx(styles.expectedValue, styles.expectedVes, "num")}>{formatVES(data.expectedVes)}</p>
        <p className={styles.expectedHint}>Fondo inicial + cobros en efectivo del turno.</p>
        <Button size="lg" block icon={<Lock />} onClick={onClose} className={styles.expectedBtn}>
          Cerrar caja
        </Button>
      </Card>

      <Card className={styles.methodsCard}>
        <CardHeader title="Cobros por método" />
        {data.methods.length === 0 ? (
          <EmptyState compact icon={<Banknote />} title="Sin cobros aún" description="Los pagos del turno aparecerán aquí." />
        ) : (
          <ul className={styles.methodList}>
            {data.methods.map((m) => (
              <li key={m.id}>
                <div>
                  <p className={styles.methodName}>{m.name}</p>
                  <p className={styles.methodMeta}>
                    {m.count} {m.count === 1 ? "pago" : "pagos"}
                    {m.currency === "VES" ? ` · ≈ ${formatUSD(m.amountUsd)}` : ""}
                  </p>
                </div>
                <strong className="num">{formatMoney(m.amount, m.currency)}</strong>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card className={styles.salesCard}>
        <CardHeader title="Ventas del turno" description={data.sales.length ? `${data.sales.length} registradas` : undefined} />
        {data.sales.length === 0 ? (
          <EmptyState compact icon={<Receipt />} title="Todavía no hay ventas" description="Ve a Vender para cobrar tu primer ticket." />
        ) : (
          <ul className={styles.saleList}>
            {data.sales.map((s) => (
              <li key={s.id} className={s.status !== "completed" ? styles.saleVoid : undefined}>
                <span className={cx(styles.saleTime, "num")}>{formatTime(s.createdAt)}</span>
                <div className={styles.saleMain}>
                  <p>{s.number}</p>
                  <p className={styles.saleMethods}>{s.methods.join(" + ") || "—"}</p>
                </div>
                <strong className="num">{formatUSD(s.totalUsd)}</strong>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

/* ---------------------------------------------------------------------------------- */

function CloseSheet({
  open,
  onClose,
  expectedUsd,
  expectedVes,
  onClosed,
}: {
  open: boolean;
  onClose: () => void;
  expectedUsd: number;
  expectedVes: number;
  onClosed: (result: NonNullable<CloseResult["result"]>) => void;
}) {
  const toast = useToast();
  const [usd, setUsd] = useState("");
  const [ves, setVes] = useState("");
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string>();
  const [pending, startTransition] = useTransition();

  const countedUsd = toAmount(usd);
  const countedVes = toAmount(ves);
  const usdDiff = diffInfo(round2(countedUsd - expectedUsd), "USD");
  const vesDiff = diffInfo(round2(countedVes - expectedVes), "VES");
  const touched = usd.trim() !== "" || ves.trim() !== "";

  function close() {
    if (!touched) {
      setError("Ingresa lo que contaste en la gaveta (usa 0 si no hay efectivo).");
      return;
    }
    setError(undefined);
    startTransition(async () => {
      const res = await closeCashAction({ countedUsd, countedVes, notes });
      if (res.error || !res.result) {
        setError(res.error ?? "No se pudo cerrar la caja.");
        return;
      }
      toast.success("Caja cerrada.");
      setUsd("");
      setVes("");
      setNotes("");
      onClosed(res.result);
    });
  }

  return (
    <Sheet
      open={open}
      onClose={onClose}
      dismissible={!pending}
      title="Cerrar caja"
      description="Cuenta el efectivo de la gaveta y regístralo."
      footer={
        <Button variant="dark" size="lg" block icon={<Lock />} loading={pending} onClick={close}>
          Cerrar caja
        </Button>
      }
    >
      <div className={styles.countBlocks}>
        <div className={styles.countBlock}>
          <div className={styles.countHead}>
            <span>Dólares</span>
            <span className="num">Esperado {formatUSD(expectedUsd)}</span>
          </div>
          <NumberField
            aria-label="Dólares contados"
            prefix="$"
            inputSize="lg"
            tone="white"
            placeholder="0,00"
            value={usd}
            onChange={(e) => setUsd(e.target.value)}
          />
          {usd.trim() !== "" && <Pill tone={usdDiff.tone}>{usdDiff.label}</Pill>}
        </div>

        <div className={styles.countBlock}>
          <div className={styles.countHead}>
            <span>Bolívares</span>
            <span className="num">Esperado {formatVES(expectedVes)}</span>
          </div>
          <NumberField
            aria-label="Bolívares contados"
            prefix="Bs"
            inputSize="lg"
            tone="white"
            placeholder="0,00"
            value={ves}
            onChange={(e) => setVes(e.target.value)}
          />
          {ves.trim() !== "" && <Pill tone={vesDiff.tone}>{vesDiff.label}</Pill>}
        </div>

        <TextField label="Nota (opcional)" placeholder="Ej. faltante por vuelto" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={300} />
        {error && <p className={styles.error}>{error}</p>}
      </div>
    </Sheet>
  );
}

function CloseSummary({ result }: { result: NonNullable<CloseResult["result"]> }) {
  const usd = diffInfo(result.diffUsd, "USD");
  const ves = diffInfo(result.diffVes, "VES");
  const ok = usd.tone === "green" && ves.tone === "green";

  return (
    <div className={styles.result}>
      <span className={cx(styles.resultIcon, !ok && styles.resultWarn)}>{ok ? <Check /> : <TriangleAlert />}</span>
      <p className={styles.resultTitle}>{ok ? "¡Caja cuadrada!" : "Caja cerrada con diferencia"}</p>
      <p className={styles.resultText}>{ok ? "El efectivo contado coincide con lo esperado." : "Revisa la diferencia antes de entregar el turno."}</p>

      <div className={styles.resultTable}>
        <div className={styles.resultHead}>
          <span />
          <span>Esperado</span>
          <span>Contado</span>
        </div>
        <div className={styles.resultRow}>
          <span>Dólares</span>
          <span className="num">{formatUSD(result.expectedUsd)}</span>
          <span className="num">{formatUSD(result.countedUsd)}</span>
        </div>
        <div className={styles.resultRow}>
          <span>Bolívares</span>
          <span className="num">{formatVES(result.expectedVes)}</span>
          <span className="num">{formatVES(result.countedVes)}</span>
        </div>
      </div>

      <div className={styles.resultPills}>
        <Pill tone={usd.tone} size="md">
          $ · {usd.label}
        </Pill>
        <Pill tone={ves.tone} size="md">
          Bs · {ves.label}
        </Pill>
      </div>
    </div>
  );
}
