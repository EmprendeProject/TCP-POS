"use client";

import { useEffect, useId, useState, type ReactNode } from "react";
import { ShoppingCart, Trash2 } from "lucide-react";
import { cx } from "@/lib/cx";
import { formatQty, formatUSD, formatVES } from "@/lib/format";
import { EmptyState } from "@/components/ui/empty-state";
import { parseNumber } from "@/components/ui/field";
import { IconButton } from "@/components/ui/icon-button";
import { ProductThumb } from "@/components/ui/product-thumb";
import { Stepper } from "@/components/ui/stepper";
import type { CartTotals } from "./cart";
import styles from "./pos.module.css";

export function TicketItems({
  totals,
  onAdd,
  onDec,
  onRemove,
  canAdd,
  surface,
}: {
  totals: CartTotals;
  onAdd: (id: string) => void;
  onDec: (id: string) => void;
  onRemove: (id: string) => void;
  canAdd: (id: string) => boolean;
  /** Fondo sobre el que se dibuja: las tarjetas contrastan con él. */
  surface: "white" | "gray";
}) {
  if (totals.lines.length === 0) {
    return (
      <EmptyState
        compact
        icon={<ShoppingCart />}
        title="Tu carrito está vacío"
        description="Toca un producto para agregarlo al carrito."
      />
    );
  }

  return (
    <ul className={cx(styles.items, surface === "white" && styles.itemsOnWhite)}>
      {totals.lines.map(({ product, qty, lineTotal }) => (
        <li key={product.id} className={styles.item}>
          <ProductThumb name={product.name} imageUrl={product.imageUrl} className={styles.itemThumb} />
          <div className={styles.itemBody}>
            <div className={styles.itemTop}>
              <div className={styles.itemTitles}>
                <p className={styles.itemName}>{product.name}</p>
                <p className={styles.itemUnit}>{formatUSD(product.price)} c/u</p>
                {product.isCombo && product.comboItems.length > 0 && (
                  <p className={styles.itemCombo}>
                    {product.comboItems.map((ci) => `${formatQty(ci.quantity)}× ${ci.name}`).join(" · ")}
                  </p>
                )}
              </div>
              <IconButton label={`Quitar ${product.name}`} variant="coral" size="sm" onClick={() => onRemove(product.id)}>
                <Trash2 />
              </IconButton>
            </div>
            <div className={styles.itemBottom}>
              <span className={cx(styles.itemTotal, "num")}>{formatUSD(lineTotal)}</span>
              <Stepper
                value={qty}
                onDecrement={() => onDec(product.id)}
                onIncrement={() => onAdd(product.id)}
                incrementDisabled={!canAdd(product.id)}
                label={product.name}
              />
            </div>
          </div>
        </li>
      ))}
    </ul>
  );
}

export function TicketTotals({
  totals,
  discount,
  includeIva,
  canDiscount = true,
  onDiscount,
  onToggleIva,
}: {
  totals: CartTotals;
  discount: number;
  includeIva: boolean;
  canDiscount?: boolean;
  onDiscount: (value: number) => void;
  onToggleIva: () => void;
}) {
  const inputId = useId();
  const [text, setText] = useState(discount > 0 ? discount.toFixed(2) : "");

  // Sincroniza el campo al limpiar el carrito o restaurarlo desde localStorage.
  useEffect(() => {
    setText((current) => {
      if (discount === 0) return current.trim() === "" ? current : "";
      const parsed = parseNumber(current);
      if (Number.isFinite(parsed) && Math.abs(parsed - discount) < 0.005) return current;
      return discount.toFixed(2);
    });
  }, [discount]);

  return (
    <section className={styles.totals} aria-label="Totales">
      <div className={styles.totalRow}>
        <span>Subtotal</span>
        <span className="num">{formatUSD(totals.subtotal)}</span>
      </div>
      {canDiscount && (
        <div className={styles.totalRow}>
          <label htmlFor={inputId}>Descuento</label>
          <span className={styles.discount}>
            <span aria-hidden>$</span>
            <input
              id={inputId}
              inputMode="decimal"
              placeholder="0.00"
              value={text}
              disabled={totals.lines.length === 0}
              onChange={(e) => {
                const next = e.target.value;
                setText(next);
                if (!next.trim()) {
                  onDiscount(0);
                  return;
                }
                const v = parseNumber(next);
                if (Number.isFinite(v)) onDiscount(v);
              }}
            />
          </span>
        </div>
      )}
      <div className={styles.totalRow}>
        <button
          type="button"
          role="switch"
          aria-checked={includeIva}
          className={cx(styles.ivaSwitch, includeIva && styles.ivaSwitchActive)}
          onClick={onToggleIva}
        >
          <span className={styles.ivaSwitchTrack} aria-hidden>
            <span className={styles.ivaSwitchThumb} />
          </span>
          <span>IVA 16%</span>
        </button>
        <span className={cx("num", !includeIva && styles.ivaMuted)}>
          {includeIva ? `+${formatUSD(totals.iva)}` : formatUSD(0)}
        </span>
      </div>
      <div className={cx(styles.totalRow, styles.grandTotal)}>
        <span className={styles.grandLabel}>
          Total
          <small>{includeIva ? "Con IVA (16%)" : "Sin IVA"}</small>
        </span>
        <span className={styles.grandValue}>
          <strong className="num">{formatUSD(totals.total)}</strong>
          <small className="num">{formatVES(totals.totalVes)}</small>
        </span>
      </div>
    </section>
  );
}

/** Barra oscura con dos acciones en píldora: [secundaria] [Cobrar]. */
export function ChargeBar({ secondary, primary, className }: { secondary: ReactNode; primary: ReactNode; className?: string }) {
  return (
    <div className={cx(styles.chargeBar, className)}>
      {secondary}
      {primary}
    </div>
  );
}
