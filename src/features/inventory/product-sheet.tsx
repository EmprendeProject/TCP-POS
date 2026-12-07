"use client";

import { useEffect, useState, useTransition } from "react";
import {
  Archive,
  ArrowLeft,
  ClipboardCheck,
  History,
  Minus,
  PackageMinus,
  PackagePlus,
  Pencil,
  Plus,
} from "lucide-react";
import { cx } from "@/lib/cx";
import { formatDay, formatQty, formatTime, formatUSD } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { NumberField, TextField, parseNumber } from "@/components/ui/field";
import { IconButton } from "@/components/ui/icon-button";
import { Pill } from "@/components/ui/pill";
import { ProductThumb } from "@/components/ui/product-thumb";
import { Sheet } from "@/components/ui/sheet";
import { useToast } from "@/components/ui/toast";
import {
  archiveProductAction,
  getMovementsAction,
  moveStockAction,
  updateProductAction,
  type Movement,
} from "./actions";
import { ProductForm } from "./product-form";
import type { InvProduct } from "./queries";
import { stockStatus } from "./status";
import styles from "./inventory.module.css";

type Mode = "detail" | "in" | "out" | "count" | "edit";
type Reason = "waste" | "damaged" | "expired" | "other";

const MOVEMENT_LABELS: Record<string, string> = {
  sale_deduction: "Venta",
  sale_return: "Devolución",
  purchase_in: "Entrada con costo",
  manual_in: "Entrada",
  manual_out: "Salida",
  manual_adjustment: "Ajuste",
  waste: "Merma",
  damaged: "Dañado",
  expired: "Vencido",
  physical_count: "Conteo físico",
  transfer_in: "Transferencia recibida",
  transfer_out: "Transferencia enviada",
};

const REASONS: Array<{ value: Reason; label: string }> = [
  { value: "waste", label: "Merma" },
  { value: "damaged", label: "Dañado" },
  { value: "expired", label: "Vencido" },
  { value: "other", label: "Otro" },
];

const TITLES: Record<Exclude<Mode, "detail">, string> = {
  in: "Entrada de stock",
  out: "Salida de stock",
  count: "Conteo físico",
  edit: "Editar producto",
};

export function ProductSheet({
  product,
  open,
  onClose,
  categories,
  canManageProducts = true,
  canAdjustStock = true,
}: {
  product: InvProduct | null;
  open: boolean;
  onClose: () => void;
  categories: Array<{ id: string; name: string }>;
  canManageProducts?: boolean;
  canAdjustStock?: boolean;
}) {
  const toast = useToast();
  const [mode, setMode] = useState<Mode>("detail");
  const [qty, setQty] = useState("");
  const [cost, setCost] = useState("");
  const [note, setNote] = useState("");
  const [reason, setReason] = useState<Reason>("waste");
  const [error, setError] = useState<string>();
  const [pending, startTransition] = useTransition();
  const [movements, setMovements] = useState<Movement[] | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const productId = product?.id;

  useEffect(() => {
    if (open) setMode("detail");
  }, [open, productId]);

  useEffect(() => {
    if (!open || !productId) return;
    let cancelled = false;
    setMovements(null);
    getMovementsAction(productId).then((res) => {
      if (!cancelled) setMovements(res.movements ?? []);
    });
    return () => {
      cancelled = true;
    };
  }, [open, productId, reloadKey]);

  function go(next: Mode) {
    setQty("");
    setCost("");
    setNote("");
    setReason("waste");
    setError(undefined);
    setMode(next);
  }

  if (!product) return null;
  const status = stockStatus(product);
  const isRecipe = product.stock === null;
  const formId = `product-edit-${product.id}`;

  const qtyN = parseNumber(qty);
  const countDiff = mode === "count" && Number.isFinite(qtyN) ? qtyN - (product.stock ?? 0) : null;

  function submitMove() {
    if (!product) return;
    const quantity = parseNumber(qty);
    if (!Number.isFinite(quantity) || quantity < 0 || (mode !== "count" && quantity === 0)) {
      setError("Ingresa una cantidad válida.");
      return;
    }
    const unitCost = cost.trim() ? parseNumber(cost) : undefined;
    if (unitCost !== undefined && (!Number.isFinite(unitCost) || unitCost < 0)) {
      setError("El costo no es válido.");
      return;
    }
    setError(undefined);
    startTransition(async () => {
      const res = await moveStockAction({
        productId: product.id,
        kind: mode as "in" | "out" | "count",
        quantity,
        unitCost,
        reason: mode === "out" ? reason : undefined,
        note: note.trim() || undefined,
      });
      if (res.error) {
        setError(res.error);
        return;
      }
      toast.success(`Stock actualizado: ${formatQty(res.balance ?? 0)} uds`);
      setReloadKey((k) => k + 1);
      go("detail");
    });
  }

  function archive() {
    if (!product) return;
    if (!window.confirm(`¿Archivar “${product.name}”? Dejará de aparecer en Vender e Inventario.`)) return;
    startTransition(async () => {
      const res = await archiveProductAction(product.id);
      if (res.error) {
        setError(res.error);
        return;
      }
      toast.success("Producto archivado.");
      onClose();
    });
  }

  const footer =
    mode === "detail" ? (
      canManageProducts ? (
        <Button
          key="open-edit"
          type="button"
          variant="outline"
          block
          size="lg"
          icon={<Pencil />}
          onClick={(e) => {
            e.preventDefault();
            go("edit");
          }}
        >
          Editar producto
        </Button>
      ) : undefined
    ) : mode === "edit" ? (
      <Button key="submit-edit" type="submit" form={formId} block size="lg" loading={pending}>
        Guardar cambios
      </Button>
    ) : (
      <Button
        key={`submit-${mode}`}
        type="button"
        variant={mode === "out" ? "dark" : "lime"}
        block
        size="lg"
        loading={pending}
        onClick={submitMove}
      >
        {mode === "in" ? "Registrar entrada" : mode === "out" ? "Registrar salida" : "Guardar conteo"}
      </Button>
    );

  return (
    <Sheet
      open={open}
      onClose={onClose}
      dismissible={!pending}
      headerStart={
        mode === "detail" ? (
          <ProductThumb name={product.name} imageUrl={product.imageUrl} size={52} />
        ) : (
          <IconButton label="Volver" variant="soft" onClick={() => go("detail")} disabled={pending}>
            <ArrowLeft />
          </IconButton>
        )
      }
      title={mode === "detail" ? product.name : TITLES[mode]}
      description={mode === "detail" ? (product.categoryName ?? "Sin categoría") : product.name}
      footer={footer}
    >
      {mode === "detail" && (
        <>
          <div className={styles.stockHero}>
            <div>
              <p className={styles.stockLabel}>En stock</p>
              {isRecipe ? (
                <p className={styles.stockRecipe}>Se descuenta por receta</p>
              ) : (
                <p className={cx(styles.stockValue, "num")}>
                  {formatQty(product.stock)} <span>uds</span>
                </p>
              )}
            </div>
            <div className={styles.stockSide}>
              <Pill tone={status.tone} size="md">
                {status.label}
              </Pill>
              {!isRecipe && product.minStock > 0 && <span>Mínimo {formatQty(product.minStock)}</span>}
            </div>
          </div>

          <div className={styles.facts}>
            <div>
              <span>Precio</span>
              <strong className="num">{formatUSD(product.price)}</strong>
            </div>
            {canManageProducts && (
              <>
                <div>
                  <span>Costo</span>
                  <strong className="num">{formatUSD(product.cost)}</strong>
                </div>
                <div>
                  <span>Margen</span>
                  <strong className="num">
                    {product.price > 0 ? `${Math.round(((product.price - product.cost) / product.price) * 100)}%` : "—"}
                  </strong>
                </div>
              </>
            )}
          </div>

          {!isRecipe && canAdjustStock && (
            <div className={styles.moveActions}>
              <Button icon={<PackagePlus />} onClick={() => go("in")}>
                Entrada
              </Button>
              <Button variant="soft" icon={<PackageMinus />} onClick={() => go("out")}>
                Salida
              </Button>
              <Button variant="soft" icon={<ClipboardCheck />} onClick={() => go("count")}>
                Conteo
              </Button>
            </div>
          )}

          <p className={styles.sectionLabel}>Movimientos recientes</p>
          {movements === null ? (
            <div className={styles.skeletonList} aria-label="Cargando movimientos">
              <span />
              <span />
              <span />
            </div>
          ) : movements.length === 0 ? (
            <EmptyState compact icon={<History />} title="Sin movimientos" description="Las entradas, salidas y ventas aparecerán aquí." />
          ) : (
            <ul className={styles.moves}>
              {movements.map((m) => (
                <li key={m.id}>
                  <span className={cx(styles.moveIcon, m.delta >= 0 ? styles.moveIn : styles.moveOut)}>
                    {m.delta >= 0 ? <Plus /> : <Minus />}
                  </span>
                  <div className={styles.moveMain}>
                    <p>{MOVEMENT_LABELS[m.type] ?? m.type}</p>
                    <p className={styles.moveMeta}>
                      {formatDay(m.createdAt)}, {formatTime(m.createdAt)}
                      {m.notes ? ` · ${m.notes}` : ""}
                    </p>
                  </div>
                  <div className={styles.moveQty}>
                    <strong className={cx("num", m.delta >= 0 ? styles.qtyIn : styles.qtyOut)}>
                      {m.delta >= 0 ? "+" : "−"}
                      {formatQty(Math.abs(m.delta))}
                    </strong>
                    <span className="num">quedan {formatQty(m.balance)}</span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </>
      )}

      {(mode === "in" || mode === "out" || mode === "count") && (
        <div className={styles.form}>
          <NumberField
            label={mode === "in" ? "Unidades que entran" : mode === "out" ? "Unidades que salen" : "¿Cuántas unidades hay?"}
            suffix="uds"
            inputSize="lg"
            placeholder="0"
            value={qty}
            onChange={(e) => setQty(e.target.value)}
            autoFocus
            hint={
              mode === "count"
                ? `Sistema: ${formatQty(product.stock)} uds${
                    countDiff !== null && countDiff !== 0
                      ? ` · diferencia ${countDiff > 0 ? "+" : "−"}${formatQty(Math.abs(countDiff))}`
                      : ""
                  }`
                : `Stock actual: ${formatQty(product.stock)} uds`
            }
          />

          {mode === "in" && (
            <NumberField
              label="Costo por unidad (opcional)"
              prefix="$"
              placeholder={product.cost > 0 ? product.cost.toFixed(2) : "0.00"}
              value={cost}
              onChange={(e) => setCost(e.target.value)}
              hint="Si lo indicas, se actualiza el costo del producto."
            />
          )}

          {mode === "out" && (
            <div>
              <p className={styles.fieldLabel}>Motivo</p>
              <div className={styles.reasons} role="radiogroup" aria-label="Motivo">
                {REASONS.map((r) => (
                  <button
                    key={r.value}
                    type="button"
                    role="radio"
                    aria-checked={reason === r.value}
                    className={cx(styles.reason, reason === r.value && styles.reasonActive)}
                    onClick={() => setReason(r.value)}
                  >
                    {r.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          <TextField
            label="Nota (opcional)"
            placeholder={mode === "in" ? "Ej. factura del proveedor" : "Ej. se rompió en el anaquel"}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={300}
          />
          {error && <p className={styles.error}>{error}</p>}
        </div>
      )}

      {mode === "edit" && (
        <>
          <ProductForm
            key={product.id}
            formId={formId}
            categories={categories}
            costLocked={isRecipe}
            error={error}
            initial={{
              name: product.name,
              category: product.categoryName ?? "",
              sku: product.sku ?? "",
              imageUrl: product.imageUrl,
              price: product.price,
              cost: product.cost,
              minStock: product.minStock,
            }}
            onSubmit={(values) => {
              setError(undefined);
              startTransition(async () => {
                const res = await updateProductAction({ ...values, id: product.id });
                if (res.error) {
                  setError(res.error);
                  return;
                }
                toast.success("Producto actualizado.");
                go("detail");
              });
            }}
          />
          <button type="button" className={styles.archive} onClick={archive} disabled={pending}>
            <Archive aria-hidden /> Archivar producto
          </button>
        </>
      )}
    </Sheet>
  );
}
