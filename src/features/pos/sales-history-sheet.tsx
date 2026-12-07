"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, ChevronDown, ChevronRight, Receipt, RotateCcw, Search, User } from "lucide-react";
import { cx } from "@/lib/cx";
import { formatDay, formatMoney, formatQty, formatRate, formatTime, formatUSD, formatVES, round2 } from "@/lib/format";
import { Chips, SearchField } from "@/components/ui/chips";
import { EmptyState } from "@/components/ui/empty-state";
import { IconButton } from "@/components/ui/icon-button";
import { Pill, type PillTone } from "@/components/ui/pill";
import { Sheet } from "@/components/ui/sheet";
import { useShell } from "@/components/shell/shell-context";
import { getSalesHistoryAction, type SaleHistoryEntry, type SalesRange } from "./actions";
import { normalize } from "./cart";
import type { PaymentMethod } from "./queries";
import type { ReceiptTicket } from "./receipt";
import { ReceiptActions } from "./receipt-actions";
import styles from "./sales-history-sheet.module.css";

const RANGE_OPTIONS: Array<{ value: SalesRange; label: string }> = [
  { value: "today", label: "Hoy" },
  { value: "yesterday", label: "Ayer" },
  { value: "7d", label: "7 días" },
  { value: "30d", label: "30 días" },
  { value: "all", label: "Todas" },
];

const STATUS_META: Record<string, { label: string; tone: PillTone }> = {
  completed: { label: "Pagada", tone: "green" },
  pending: { label: "Pendiente", tone: "amber" },
  cancelled: { label: "Anulada", tone: "coral" },
  refunded: { label: "Devuelta", tone: "blue" },
};

function summarizeItems(sale: SaleHistoryEntry): string {
  if (sale.items.length === 0) return "Sin detalle de productos";
  const preview = sale.items
    .slice(0, 2)
    .map((item) => (item.quantity === 1 ? item.name : `${formatQty(item.quantity)}× ${item.name}`))
    .join(", ");
  return sale.items.length > 2 ? `${preview} +${sale.items.length - 2}` : preview;
}

export function SalesHistorySheet({
  open,
  onClose,
  methods,
  version,
}: {
  open: boolean;
  onClose: () => void;
  methods: PaymentMethod[];
  version: number;
}) {
  const [range, setRange] = useState<SalesRange>("today");
  const [onlyMine, setOnlyMine] = useState(false);
  const [methodId, setMethodId] = useState("all");
  const [status, setStatus] = useState("all");
  const [query, setQuery] = useState("");
  const [sales, setSales] = useState<SaleHistoryEntry[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string>();
  const [selected, setSelected] = useState<SaleHistoryEntry | null>(null);
  const reqId = useRef(0);

  const loadHistory = useCallback(async (nextRange: SalesRange, nextOnlyMine: boolean) => {
    const id = ++reqId.current;
    setLoading(true);
    setError(undefined);
    try {
      const res = await getSalesHistoryAction({ range: nextRange, onlyMine: nextOnlyMine });
      if (id !== reqId.current) return;
      if (res.error) {
        setError(res.error);
        return;
      }
      setSales(res.sales ?? []);
    } catch {
      if (id !== reqId.current) return;
      setError("No se pudo cargar el historial de ventas.");
    } finally {
      if (id === reqId.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open) {
      reqId.current += 1;
      setSelected(null);
      return;
    }
    void loadHistory(range, onlyMine);
  }, [open, range, onlyMine, version, loadHistory]);

  const filtered = useMemo(() => {
    const list = sales ?? [];
    const q = normalize(query.trim());
    return list.filter((s) => {
      if (status !== "all" && s.status !== status) return false;
      if (methodId !== "all" && !s.payments.some((p) => p.methodId === methodId)) return false;
      if (!q) return true;
      return (
        normalize(s.number).includes(q) ||
        s.items.some((i) => normalize(i.name).includes(q)) ||
        s.payments.some((p) => normalize(p.methodName).includes(q) || normalize(p.reference ?? "").includes(q))
      );
    });
  }, [sales, query, status, methodId]);

  const summary = useMemo(() => {
    let totalUsd = 0;
    let totalVes = 0;
    for (const s of filtered) {
      if (s.status !== "completed") continue;
      totalUsd += s.totalUsd;
      totalVes += s.totalVes;
    }
    return { count: filtered.length, totalUsd: round2(totalUsd), totalVes: round2(totalVes) };
  }, [filtered]);

  const hasCustomFilters = range !== "today" || onlyMine || methodId !== "all" || status !== "all" || query.trim() !== "";

  function resetFilters() {
    setRange("today");
    setOnlyMine(false);
    setMethodId("all");
    setStatus("all");
    setQuery("");
  }

  return (
    <Sheet
      open={open}
      onClose={onClose}
      size="lg"
      headerStart={
        selected ? (
          <IconButton label="Volver al historial" variant="soft" onClick={() => setSelected(null)}>
            <ArrowLeft />
          </IconButton>
        ) : undefined
      }
      title={selected ? selected.number : "Historial de ventas"}
      description={
        selected
          ? `${formatDay(selected.createdAt)}, ${formatTime(selected.createdAt)}`
          : "Consulta y filtra las ventas de esta sucursal."
      }
    >
      {selected ? (
        <SaleDetail sale={selected} />
      ) : (
        <>
          <div className={styles.filters}>
            <SearchField
              value={query}
              onChange={setQuery}
              placeholder="Buscar # venta, producto o referencia"
            />

            <Chips<SalesRange> label="Período" value={range} onChange={setRange} options={RANGE_OPTIONS} />

            <div className={styles.filterRow}>
              <div className={styles.selectWrap}>
                <select
                  aria-label="Filtrar por método de pago"
                  className={cx(styles.select, methodId !== "all" && styles.selectActive)}
                  value={methodId}
                  onChange={(e) => setMethodId(e.target.value)}
                >
                  <option value="all">Todos los pagos</option>
                  {methods.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </select>
                <ChevronDown className={styles.selectArrow} aria-hidden />
              </div>

              <div className={styles.selectWrap}>
                <select
                  aria-label="Filtrar por estado"
                  className={cx(styles.select, status !== "all" && styles.selectActive)}
                  value={status}
                  onChange={(e) => setStatus(e.target.value)}
                >
                  <option value="all">Todos los estados</option>
                  <option value="completed">Pagadas</option>
                  <option value="cancelled">Anuladas</option>
                  <option value="pending">Pendientes</option>
                  <option value="refunded">Devueltas</option>
                </select>
                <ChevronDown className={styles.selectArrow} aria-hidden />
              </div>

              <button
                type="button"
                className={cx(styles.toggle, onlyMine && styles.toggleActive)}
                aria-pressed={onlyMine}
                onClick={() => setOnlyMine((v) => !v)}
              >
                <User aria-hidden />
                Mis ventas
              </button>
            </div>
          </div>

          {!loading && !error && (
            <div className={styles.summary}>
              <div className={styles.summaryLeft}>
                <span className={styles.summaryCount}>
                  {summary.count} {summary.count === 1 ? "venta" : "ventas"}
                </span>
                <strong className={cx(styles.summaryTotal, "num")}>{formatUSD(summary.totalUsd)}</strong>
                <span className={cx(styles.summaryVes, "num")}>{formatVES(summary.totalVes)}</span>
              </div>
              {hasCustomFilters && (
                <button type="button" className={styles.resetBtn} onClick={resetFilters}>
                  <RotateCcw aria-hidden />
                  Limpiar
                </button>
              )}
            </div>
          )}

          {error ? (
            <div className={styles.errorBox} role="alert">
              <span>{error}</span>
              <button type="button" className={styles.errorRetry} onClick={() => void loadHistory(range, onlyMine)}>
                Reintentar
              </button>
            </div>
          ) : loading ? (
            <div className={styles.skeletonList} aria-label="Cargando historial">
              <span />
              <span />
              <span />
            </div>
          ) : filtered.length === 0 ? (
            <EmptyState
              compact
              icon={hasCustomFilters ? <Search /> : <Receipt />}
              title={hasCustomFilters ? "Sin resultados" : "Aún no hay ventas"}
              description={
                hasCustomFilters
                  ? "Prueba cambiando el período, el método de pago o la búsqueda."
                  : "Cuando cobres tu primera venta aparecerá aquí."
              }
            />
          ) : (
            <ul className={styles.list}>
              {filtered.map((s) => {
                const st = STATUS_META[s.status] ?? { label: s.status, tone: "neutral" as const };
                const methodNames = [...new Set(s.payments.map((p) => p.methodName))].join(" + ") || "—";
                return (
                  <li key={s.id}>
                    <button
                      type="button"
                      className={cx(styles.row, s.status !== "completed" && styles.rowVoid)}
                      onClick={() => setSelected(s)}
                    >
                      <div className={styles.rowMain}>
                        <div className={styles.rowTop}>
                          <span className={styles.rowNum}>{s.number}</span>
                          {s.taxUsd > 0 && <Pill tone="neutral">IVA</Pill>}
                          {s.status !== "completed" && <Pill tone={st.tone}>{st.label}</Pill>}
                        </div>
                        <p className={styles.rowSub}>{summarizeItems(s)}</p>
                        <p className={cx(styles.rowMeta, "num")}>
                          {range === "today" ? formatTime(s.createdAt) : `${formatDay(s.createdAt)} · ${formatTime(s.createdAt)}`} ·{" "}
                          {methodNames}
                        </p>
                      </div>
                      <div className={styles.rowRight}>
                        <div className={styles.rowAmounts}>
                          <span className={cx(styles.rowUsd, "num")}>{formatUSD(s.totalUsd)}</span>
                          <span className={cx(styles.rowVes, "num")}>{formatVES(s.totalVes)}</span>
                        </div>
                        <ChevronRight className={styles.chevron} aria-hidden />
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
    </Sheet>
  );
}

function SaleDetail({ sale }: { sale: SaleHistoryEntry }) {
  const { info } = useShell();
  const st = STATUS_META[sale.status] ?? { label: sale.status, tone: "neutral" as const };

  const ticket: ReceiptTicket = {
    businessName: info.businessName,
    businessLogoUrl: info.businessLogoUrl,
    businessTaxId: info.businessTaxId,
    businessPhone: info.businessPhone,
    businessAddress: info.businessAddress,
    branchName: info.branchName,
    sellerName: sale.sellerName ?? info.userName,
    saleNumber: sale.number,
    createdAt: sale.createdAt,
    status: sale.status,
    rateUsed: sale.rateUsed,
    subtotalUsd: sale.subtotalUsd,
    discountUsd: sale.discountUsd,
    taxUsd: sale.taxUsd,
    totalUsd: sale.totalUsd,
    totalVes: sale.totalVes,
    items: sale.items.map((item) => ({
      name: item.name,
      quantity: item.quantity,
      unitPriceUsd: item.unitPriceUsd,
      lineTotalUsd: item.lineTotalUsd,
    })),
    payments: sale.payments.map((pay) => ({
      methodName: pay.methodName,
      currency: pay.currency,
      amountOriginal: pay.amountOriginal,
      reference: pay.reference,
    })),
  };

  return (
    <>
      <div className={styles.detailHero}>
        <Pill tone={st.tone} size="md">
          {st.label}
        </Pill>
        <p className={cx(styles.detailTotal, "num")}>{formatUSD(sale.totalUsd)}</p>
        <p className={cx(styles.detailVes, "num")}>{formatVES(sale.totalVes)}</p>
        <p className={cx(styles.detailRate, "num")}>Tasa aplicada: Bs {formatRate(sale.rateUsed)}</p>
      </div>

      <p className={styles.sectionTitle}>
        Productos ({formatQty(sale.items.reduce((sum, i) => sum + i.quantity, 0))})
      </p>
      <ul className={styles.detailList}>
        {sale.items.map((item) => (
          <li key={item.id} className={styles.detailItem}>
            <div className={styles.detailItemMain}>
              <span className={styles.detailItemName}>
                {formatQty(item.quantity)}× {item.name}
              </span>
              <span className={cx(styles.detailItemMeta, "num")}>{formatUSD(item.unitPriceUsd)} c/u</span>
            </div>
            <div className={styles.detailItemAmount}>
              <strong className="num">{formatUSD(item.lineTotalUsd)}</strong>
            </div>
          </li>
        ))}
      </ul>

      <div className={styles.detailBreakdown}>
        <div>
          <span>Subtotal</span>
          <strong className="num">{formatUSD(sale.subtotalUsd)}</strong>
        </div>
        {sale.discountUsd > 0 && (
          <div>
            <span>Descuento</span>
            <strong className="num">−{formatUSD(sale.discountUsd)}</strong>
          </div>
        )}
        {sale.taxUsd > 0 && (
          <div>
            <span>IVA (16%)</span>
            <strong className="num">+{formatUSD(sale.taxUsd)}</strong>
          </div>
        )}
        <div className={styles.detailBreakdownTotal}>
          <span>Total</span>
          <strong className="num">{formatUSD(sale.totalUsd)}</strong>
        </div>
      </div>

      <p className={styles.sectionTitle}>Pagos registrados</p>
      <ul className={styles.detailList}>
        {sale.payments.map((pay) => (
          <li key={pay.id} className={styles.detailItem}>
            <div className={styles.detailItemMain}>
              <span className={styles.detailItemName}>{pay.methodName}</span>
              {pay.reference && <span className={styles.detailItemMeta}>Ref. {pay.reference}</span>}
            </div>
            <div className={styles.detailItemAmount}>
              <strong className="num">{formatMoney(pay.amountOriginal, pay.currency)}</strong>
              {pay.currency === "VES" && <small className="num">≈ {formatUSD(pay.amountUsd)}</small>}
            </div>
          </li>
        ))}
      </ul>

      <ReceiptActions key={sale.id} ticket={ticket} showPreviewToggle={false} />
    </>
  );
}
