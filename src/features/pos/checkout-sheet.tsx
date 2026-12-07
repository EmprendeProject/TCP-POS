"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Banknote, Coins, CreditCard, Landmark, Send, Smartphone, Wallet, X, type LucideIcon } from "lucide-react";
import { cx } from "@/lib/cx";
import { formatMoney, formatRate, formatUSD, formatVES, round2 } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { NumberField, TextField, parseNumber } from "@/components/ui/field";
import { Sheet } from "@/components/ui/sheet";
import { IVA_RATE, normalize } from "./cart";
import type { PaymentMethod } from "./queries";
import styles from "./pos.module.css";

const METHOD_ICONS: Record<string, LucideIcon> = {
  cash_usd: Banknote,
  cash_ves: Banknote,
  pago_movil: Smartphone,
  pos_card_ves: CreditCard,
  zelle: Send,
  binance: Coins,
  transfer_ves: Landmark,
};

function findDefaultMethod(methods: PaymentMethod[]): PaymentMethod | null {
  return (
    methods.find((m) => m.code === "pos_card_ves") ??
    methods.find((m) => normalize(m.name).includes("punto de venta")) ??
    null
  );
}

type PayLine = { key: number; methodId: string; amount: string; reference: string };

export type AppliedPayment = { methodId: string; amount: number; reference?: string };
export type Change = { usd: number; ves: number };

/**
 * Reparte lo cobrado contra el total. Los métodos que no son efectivo se aplican primero,
 * así el excedente (vuelto) siempre sale del efectivo y no infla el arqueo de caja.
 */
function allocate(lines: PayLine[], methods: Map<string, PaymentMethod>, total: number, rate: number) {
  const ordered = [...lines].sort(
    (a, b) => Number(methods.get(a.methodId)?.isCash ?? 0) - Number(methods.get(b.methodId)?.isCash ?? 0)
  );
  let remaining = total;
  let paidUsd = 0;
  let nonCashOver = false;
  const change: Change = { usd: 0, ves: 0 };
  const applied: AppliedPayment[] = [];

  for (const line of ordered) {
    const method = methods.get(line.methodId);
    const amount = parseNumber(line.amount);
    if (!method || !(amount > 0)) continue;
    const toUsd = (v: number) => (method.currency === "USD" ? v : v / rate);
    paidUsd += toUsd(amount);

    const remainingInCurrency = Math.max(round2(method.currency === "USD" ? remaining : remaining * rate), 0);
    const use = round2(Math.min(amount, remainingInCurrency));
    if (use > 0) {
      applied.push({ methodId: method.id, amount: use, reference: line.reference.trim() || undefined });
      remaining -= toUsd(use);
    }
    const extra = round2(amount - use);
    if (extra > 0) {
      if (!method.isCash) nonCashOver = true;
      else if (method.currency === "USD") change.usd = round2(change.usd + extra);
      else change.ves = round2(change.ves + extra);
    }
  }

  return { applied, change, nonCashOver, paidUsd: round2(paidUsd), remaining: Math.max(round2(remaining), 0) };
}

export function CheckoutSheet({
  open,
  onClose,
  baseTotal,
  iva,
  includeIva,
  onToggleIva,
  total,
  totalVes,
  rate,
  itemCount,
  methods,
  submitting,
  onConfirm,
}: {
  open: boolean;
  onClose: () => void;
  baseTotal: number;
  iva: number;
  includeIva: boolean;
  onToggleIva: () => void;
  total: number;
  totalVes: number;
  rate: number;
  itemCount: number;
  methods: PaymentMethod[];
  submitting: boolean;
  onConfirm: (payments: AppliedPayment[], change: Change) => void;
}) {
  const [lines, setLines] = useState<PayLine[]>([]);
  const nextKey = useRef(1);
  const focusKey = useRef<number | null>(null);
  const autoDefaultKey = useRef<number | null>(null);
  const prevTotalRef = useRef<number | null>(null);
  const inputs = useRef(new Map<number, HTMLInputElement>());
  const methodById = useMemo(() => new Map(methods.map((m) => [m.id, m])), [methods]);
  const openSeedRef = useRef({ methods, total, rate });
  openSeedRef.current = { methods, total, rate };

  useEffect(() => {
    if (!open) {
      autoDefaultKey.current = null;
      prevTotalRef.current = null;
      return;
    }
    const seed = openSeedRef.current;
    prevTotalRef.current = seed.total;
    const defaultMethod = findDefaultMethod(seed.methods);
    if (defaultMethod && seed.total > 0 && seed.rate > 0) {
      const amount = round2(defaultMethod.currency === "USD" ? seed.total : seed.total * seed.rate);
      const key = nextKey.current++;
      autoDefaultKey.current = key;
      focusKey.current = null;
      setLines([{ key, methodId: defaultMethod.id, amount: amount.toFixed(2), reference: "" }]);
    } else {
      autoDefaultKey.current = null;
      setLines([]);
    }
  }, [open]);

  // Si el vendedor activa o desactiva el IVA con Cobrar abierto, ajusta un pago único exacto al nuevo total.
  useEffect(() => {
    if (!open) return;
    const prevTotal = prevTotalRef.current;
    prevTotalRef.current = total;
    if (prevTotal === null || Math.abs(prevTotal - total) < 0.001) return;

    setLines((current) => {
      if (current.length !== 1) return current;
      const line = current[0];
      const method = methodById.get(line.methodId);
      if (!method) return current;
      const isAutoDefault = autoDefaultKey.current !== null && line.key === autoDefaultKey.current;
      const prevExpected = round2(method.currency === "USD" ? prevTotal : prevTotal * rate);
      const currentAmount = parseNumber(line.amount);
      const matchedExact = Number.isFinite(currentAmount) && Math.abs(currentAmount - prevExpected) <= 0.02;
      if (!isAutoDefault && !matchedExact) return current;
      const nextAmount = round2(method.currency === "USD" ? total : total * rate);
      return [{ ...line, amount: nextAmount > 0 ? nextAmount.toFixed(2) : "" }];
    });
  }, [open, total, rate, methodById]);

  useEffect(() => {
    if (focusKey.current === null) return;
    const el = inputs.current.get(focusKey.current);
    focusKey.current = null;
    el?.focus();
    el?.select();
  }, [lines]);

  const result = useMemo(() => allocate(lines, methodById, total, rate), [lines, methodById, total, rate]);
  const canConfirm = result.applied.length > 0 && result.remaining <= 0.01 && !result.nonCashOver;
  const hasChange = result.change.usd > 0 || result.change.ves > 0;

  function addMethod(method: PaymentMethod) {
    const existing = lines.find((l) => l.methodId === method.id);
    if (existing) {
      inputs.current.get(existing.key)?.focus();
      return;
    }
    // Si Punto de Venta quedó preseleccionado sin tocar, elegir otro método lo reemplaza directo.
    const replacingDefault =
      autoDefaultKey.current !== null && lines.length === 1 && lines[0].key === autoDefaultKey.current;
    autoDefaultKey.current = null;

    const due = replacingDefault ? total : result.remaining;
    const amount = due > 0 ? round2(method.currency === "USD" ? due : due * rate) : 0;
    const key = nextKey.current++;
    focusKey.current = key;
    const nextLine: PayLine = { key, methodId: method.id, amount: amount > 0 ? amount.toFixed(2) : "", reference: "" };
    setLines((current) => (replacingDefault ? [nextLine] : [...current, nextLine]));
  }

  function updateLine(key: number, patch: Partial<PayLine>) {
    autoDefaultKey.current = null;
    setLines((current) => current.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  }

  function removeLine(key: number) {
    autoDefaultKey.current = null;
    setLines((current) => current.filter((l) => l.key !== key));
  }

  /** Lo que falta por cubrir sin contar esta línea (para los billetes rápidos). */
  function dueWithout(key: number): number {
    const others = lines.filter((l) => l.key !== key);
    return allocate(others, methodById, total, rate).remaining;
  }

  let footerLabel = "Confirmar cobro";
  if (!canConfirm) {
    if (result.nonCashOver) footerLabel = "El pago supera el total";
    else if (result.applied.length === 0) footerLabel = "Elige un método de pago";
    else footerLabel = `Faltan ${formatUSD(result.remaining)}`;
  }

  return (
    <Sheet
      open={open}
      onClose={onClose}
      dismissible={!submitting}
      title="Cobrar"
      description={`${itemCount} ${itemCount === 1 ? "producto" : "productos"} · Tasa Bs ${formatRate(rate)}`}
      size="lg"
      footer={
        <Button
          block
          size="lg"
          disabled={!canConfirm}
          loading={submitting}
          onClick={() => onConfirm(result.applied, result.change)}
        >
          {footerLabel}
        </Button>
      }
    >
      <div className={styles.due}>
        <p className={styles.dueLabel}>{includeIva ? "Total a cobrar · con IVA (16%)" : "Total a cobrar · sin IVA"}</p>
        <p className={cx(styles.dueValue, "num")}>{formatUSD(total)}</p>
        <p className={cx(styles.dueVes, "num")}>{formatVES(totalVes)}</p>
        <div className={styles.dueIvaWrap}>
          <button
            type="button"
            role="switch"
            aria-checked={includeIva}
            className={cx(styles.dueIvaBtn, includeIva && styles.dueIvaBtnActive)}
            onClick={onToggleIva}
            disabled={submitting}
          >
            <span className={styles.dueIvaSwitch} aria-hidden>
              <span className={styles.dueIvaKnob} />
            </span>
            <span>{includeIva ? "Con IVA 16%" : "Sumar IVA 16%"}</span>
            <span className={cx(styles.dueIvaChip, "num")}>
              +{formatUSD(includeIva ? iva : round2(baseTotal * IVA_RATE))}
            </span>
          </button>
          {includeIva && (
            <p className={cx(styles.dueBaseHint, "num")}>
              Sin IVA: {formatUSD(baseTotal)} · IVA 16%: {formatUSD(iva)}
            </p>
          )}
        </div>
      </div>

      <p className={styles.sectionLabel}>Método de pago</p>
      <div className={styles.methods}>
        {methods.map((m) => {
          const Icon = METHOD_ICONS[m.code] ?? Wallet;
          const active = lines.some((l) => l.methodId === m.id);
          return (
            <button
              key={m.id}
              type="button"
              className={cx(styles.method, active && styles.methodActive)}
              onClick={() => addMethod(m)}
              aria-pressed={active}
            >
              <span className={styles.methodIcon}>
                <Icon aria-hidden />
              </span>
              <span className={styles.methodName}>{m.name}</span>
              <span className={styles.methodCur}>{m.currency === "USD" ? "$" : "Bs"}</span>
            </button>
          );
        })}
      </div>

      {lines.length > 0 && (
        <div className={styles.payLines}>
          {lines.map((line) => {
            const method = methodById.get(line.methodId);
            if (!method) return null;
            const amount = parseNumber(line.amount);
            const due = method.isCash && method.currency === "USD" ? dueWithout(line.key) : 0;
            const bills =
              due > 0
                ? [...new Set([round2(due), ...[5, 10, 20, 50, 100].filter((b) => b > due)])].slice(0, 4)
                : [];
            return (
              <div key={line.key} className={styles.payLine}>
                <div className={styles.payLineHead}>
                  <span>{method.name}</span>
                  <button type="button" onClick={() => removeLine(line.key)} aria-label={`Quitar ${method.name}`}>
                    <X />
                  </button>
                </div>
                <NumberField
                  ref={(el) => {
                    if (el) inputs.current.set(line.key, el);
                    else inputs.current.delete(line.key);
                  }}
                  aria-label={`Monto en ${method.name}`}
                  prefix={method.currency === "USD" ? "$" : "Bs"}
                  inputSize="lg"
                  tone="white"
                  value={line.amount}
                  placeholder="0,00"
                  onChange={(e) => updateLine(line.key, { amount: e.target.value })}
                  hint={
                    method.currency === "VES" && amount > 0 ? `≈ ${formatUSD(amount / rate)}` : method.isCash ? "Monto recibido" : undefined
                  }
                />
                {bills.length > 0 && (
                  <div className={styles.bills}>
                    {bills.map((b, i) => (
                      <button key={b} type="button" onClick={() => updateLine(line.key, { amount: b.toFixed(2) })}>
                        {i === 0 ? "Exacto" : formatUSD(b).replace(".00", "")}
                      </button>
                    ))}
                  </div>
                )}
                {method.requiresReference && (
                  <TextField
                    aria-label="Referencia"
                    tone="white"
                    placeholder="Referencia (opcional)"
                    value={line.reference}
                    onChange={(e) => updateLine(line.key, { reference: e.target.value })}
                    maxLength={80}
                  />
                )}
              </div>
            );
          })}
        </div>
      )}

      {lines.length > 0 && (
        <div className={styles.paySummary}>
          <div>
            <span>Recibido</span>
            <strong className="num">{formatUSD(result.paidUsd)}</strong>
          </div>
          {hasChange ? (
            <div className={styles.changeRow}>
              <span>Vuelto</span>
              <strong className="num">
                {[
                  result.change.usd > 0 && formatMoney(result.change.usd, "USD"),
                  result.change.ves > 0 && formatMoney(result.change.ves, "VES"),
                ]
                  .filter(Boolean)
                  .join(" + ")}
              </strong>
            </div>
          ) : (
            <div className={result.remaining > 0.01 ? styles.dueRow : undefined}>
              <span>Restante</span>
              <strong className="num">{formatUSD(result.remaining)}</strong>
            </div>
          )}
        </div>
      )}
    </Sheet>
  );
}
