"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { format } from "date-fns";
import { es } from "date-fns/locale";
import {
  Boxes,
  AlertTriangle,
  ArrowDownUp,
  Search,
  DollarSign,
  History,
  Plus,
  Package,
} from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Label, SelectNative } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { formatQty, formatUSD, formatVES, usdToVes } from "@/lib/currency";
import { adjustInventoryAction } from "./actions";

export interface StockItemView {
  itemType: "ingredient" | "product";
  itemId: string;
  name: string;
  sku: string | null;
  categoryLabel: string;
  quantityOnHand: number;
  minStock: number;
  avgUnitCostUsd: number;
  purchaseUnitAbbr: string;
  consumptionUnitAbbr: string;
  conversionFactor: number;
}

export interface MovementRow {
  id: string;
  item_type: "ingredient" | "product";
  movement_type: string;
  quantity_delta: number;
  unit_cost_usd: number;
  balance_after: number;
  notes: string | null;
  created_at: string;
  ingredient?: { name: string; consumption_unit?: { abbreviation: string } | null } | null;
  product?: { name: string } | null;
}

const MOVEMENT_LABELS: Record<
  string,
  { label: string; variant: "success" | "destructive" | "warning" | "info" | "secondary" }
> = {
  sale_deduction: { label: "Venta POS", variant: "secondary" },
  sale_return: { label: "Devolución", variant: "info" },
  purchase_in: { label: "Compra", variant: "success" },
  manual_in: { label: "Entrada", variant: "success" },
  manual_out: { label: "Salida", variant: "warning" },
  waste: { label: "Merma", variant: "destructive" },
  damaged: { label: "Dañado", variant: "destructive" },
  expired: { label: "Vencido", variant: "destructive" },
  physical_count: { label: "Conteo físico", variant: "info" },
  transfer_in: { label: "Transfer (+)", variant: "info" },
  transfer_out: { label: "Transfer (-)", variant: "warning" },
};

export function InventoryView({
  businessId,
  branchId,
  warehouseId,
  warehouseName,
  exchangeRate,
  items,
  movements,
}: {
  businessId: string;
  branchId: string;
  warehouseId: string;
  warehouseName: string;
  exchangeRate: number;
  items: StockItemView[];
  movements: MovementRow[];
}) {
  const router = useRouter();
  const [tab, setTab] = useState<"stock" | "kardex">("stock");
  const [search, setSearch] = useState("");
  const [filterMode, setFilterMode] = useState<"all" | "low" | "ingredient" | "product">("all");
  const [modalOpen, setModalOpen] = useState(false);
  const [selectedItem, setSelectedItem] = useState<StockItemView | null>(null);
  const [movementType, setMovementType] = useState<
    "purchase_in" | "manual_in" | "manual_out" | "waste" | "damaged" | "expired" | "physical_count"
  >("purchase_in");
  const [inputQty, setInputQty] = useState("1");
  const [usePurchaseUnit, setUsePurchaseUnit] = useState(true);
  const [unitCostUsd, setUnitCostUsd] = useState("");
  const [notes, setNotes] = useState("");
  const [isPending, startTransition] = useTransition();

  const stats = useMemo(() => {
    const totalValuation = items.reduce(
      (sum, i) => sum + Math.max(i.quantityOnHand, 0) * i.avgUnitCostUsd,
      0
    );
    const lowCount = items.filter(
      (i) => i.minStock > 0 && i.quantityOnHand <= i.minStock
    ).length;
    return { totalValuation, lowCount, totalRefs: items.length };
  }, [items]);

  const filteredItems = useMemo(() => {
    return items.filter((i) => {
      if (filterMode === "low" && !(i.minStock > 0 && i.quantityOnHand <= i.minStock))
        return false;
      if (filterMode === "ingredient" && i.itemType !== "ingredient") return false;
      if (filterMode === "product" && i.itemType !== "product") return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        return (
          i.name.toLowerCase().includes(q) ||
          (i.sku ?? "").toLowerCase().includes(q) ||
          i.categoryLabel.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [items, filterMode, search]);

  function openMovementModal(item: StockItemView) {
    setSelectedItem(item);
    setMovementType("purchase_in");
    setInputQty("1");
    setUsePurchaseUnit(item.itemType === "ingredient" && item.conversionFactor > 1);
    setUnitCostUsd(
      item.itemType === "ingredient" && item.conversionFactor > 1
        ? String(Number((item.avgUnitCostUsd * item.conversionFactor).toFixed(2)))
        : String(Number(item.avgUnitCostUsd.toFixed(4)))
    );
    setNotes("");
    setModalOpen(true);
  }

  function handleSaveMovement(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedItem) return;
    startTransition(async () => {
      const res = await adjustInventoryAction({
        businessId,
        branchId,
        warehouseId,
        itemType: selectedItem.itemType,
        itemId: selectedItem.itemId,
        movementType,
        inputQty: Number(inputQty),
        usePurchaseUnit:
          selectedItem.itemType === "ingredient" &&
          movementType !== "physical_count" &&
          usePurchaseUnit,
        unitCostUsd:
          movementType === "purchase_in" && unitCostUsd !== ""
            ? Number(unitCostUsd)
            : undefined,
        notes,
      });
      if (res.error) toast.error(res.error);
      else {
        toast.success("Inventario actualizado y registrado en Kardex");
        setModalOpen(false);
        router.refresh();
      }
    });
  }

  const previewConvertedQty =
    selectedItem &&
    selectedItem.itemType === "ingredient" &&
    movementType !== "physical_count" &&
    usePurchaseUnit
      ? Number(inputQty || 0) * selectedItem.conversionFactor
      : Number(inputQty || 0);

  return (
    <div className="max-w-5xl mx-auto space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Inventario</h1>
          <p className="text-xs sm:text-sm text-[var(--muted-foreground)]">
            {warehouseName} · Conversión automática compra → consumo, mermas y valoración real.
          </p>
        </div>
        {items.length > 0 && (
          <Button onClick={() => openMovementModal(items[0])}>
            <Plus className="h-4 w-4" />
            Registrar movimiento
          </Button>
        )}
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Card>
          <CardContent className="p-4 space-y-1">
            <p className="text-[11px] font-medium text-[var(--muted-foreground)] flex items-center gap-1.5">
              <DollarSign className="h-3.5 w-3.5 text-emerald-600" />
              Valoración
            </p>
            <p className="text-lg sm:text-xl font-bold tabular-nums">
              {formatUSD(stats.totalValuation)}
            </p>
            <p className="text-[11px] text-[var(--muted-foreground)] tabular-nums">
              {formatVES(usdToVes(stats.totalValuation, exchangeRate))}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4 space-y-1">
            <p className="text-[11px] font-medium text-[var(--muted-foreground)] flex items-center gap-1.5">
              <AlertTriangle className="h-3.5 w-3.5 text-amber-600" />
              Stock Bajo
            </p>
            <p className="text-lg sm:text-xl font-bold tabular-nums text-amber-600 dark:text-amber-400">
              {stats.lowCount}
            </p>
            <p className="text-[11px] text-[var(--muted-foreground)]">Por reponer</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4 space-y-1">
            <p className="text-[11px] font-medium text-[var(--muted-foreground)] flex items-center gap-1.5">
              <Boxes className="h-3.5 w-3.5 text-[var(--brand)]" />
              Referencias
            </p>
            <p className="text-lg sm:text-xl font-bold tabular-nums">{stats.totalRefs}</p>
            <p className="text-[11px] text-[var(--muted-foreground)]">Activas</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4 space-y-1">
            <p className="text-[11px] font-medium text-[var(--muted-foreground)] flex items-center gap-1.5">
              <History className="h-3.5 w-3.5 text-sky-600" />
              Kardex
            </p>
            <p className="text-lg sm:text-xl font-bold tabular-nums">{movements.length}</p>
            <p className="text-[11px] text-[var(--muted-foreground)]">Movimientos</p>
          </CardContent>
        </Card>
      </div>

      {/* Tabs + Search & Filter Pills */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex rounded-full border border-[var(--border)] bg-[var(--card)] p-1 shadow-soft">
            <button
              type="button"
              onClick={() => setTab("stock")}
              className={`rounded-full px-4 py-1.5 text-xs font-semibold cursor-pointer transition-colors ${
                tab === "stock"
                  ? "bg-[var(--brand)] text-white"
                  : "text-[var(--muted-foreground)]"
              }`}
            >
              Existencias ({items.length})
            </button>
            <button
              type="button"
              onClick={() => setTab("kardex")}
              className={`rounded-full px-4 py-1.5 text-xs font-semibold cursor-pointer transition-colors ${
                tab === "kardex"
                  ? "bg-[var(--brand)] text-white"
                  : "text-[var(--muted-foreground)]"
              }`}
            >
              Kardex ({movements.length})
            </button>
          </div>

          {tab === "stock" && (
            <div className="flex gap-1.5 overflow-x-auto no-scrollbar">
              {[
                { id: "all", label: "Todos" },
                { id: "low", label: "Stock bajo" },
                { id: "ingredient", label: "Insumos" },
                { id: "product", label: "Terminados" },
              ].map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setFilterMode(f.id as typeof filterMode)}
                  className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-semibold cursor-pointer ${
                    filterMode === f.id
                      ? "bg-[var(--brand-tint)] text-[var(--brand-ink)]"
                      : "bg-[var(--card)] border border-[var(--border)] text-[var(--muted-foreground)]"
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          )}
        </div>

        {tab === "stock" && (
          <div className="relative">
            <Search className="h-4 w-4 text-[var(--muted-foreground)] absolute left-4 top-3.5" />
            <Input
              placeholder="Buscar insumo, SKU o categoría..."
              className="pl-11 rounded-full shadow-soft"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        )}
      </div>

      {/* Reference-style Clean Inventory List Cards */}
      {tab === "stock" ? (
        filteredItems.length === 0 ? (
          <EmptyState
            icon={Boxes}
            title="Sin ítems en inventario"
            description="Crea materias primas en Recetas y Costos o productos con control de inventario."
          />
        ) : (
          <Card className="rounded-3xl overflow-hidden divide-y divide-[var(--border)]">
            {filteredItems.map((i) => {
              const isOut = i.quantityOnHand <= 0;
              const isLow = i.minStock > 0 && i.quantityOnHand <= i.minStock;
              const equivPurchase =
                i.conversionFactor > 1
                  ? i.quantityOnHand / i.conversionFactor
                  : null;
              const valuation = Math.max(i.quantityOnHand, 0) * i.avgUnitCostUsd;

              return (
                <div
                  key={`${i.itemType}-${i.itemId}`}
                  className="p-4 sm:px-5 hover:bg-[var(--brand-soft)]/35 transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="flex items-start gap-3.5 min-w-0 flex-1">
                    <div className="h-11 w-11 rounded-2xl bg-[var(--brand-soft)] text-[var(--brand)] flex items-center justify-center shrink-0">
                      <Package className="h-5 w-5" />
                    </div>
                    <div className="flex-1 min-w-0 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="font-bold text-sm sm:text-base truncate">{i.name}</p>
                        <div className="flex items-center gap-1.5">
                          <Badge variant="brand">{i.categoryLabel}</Badge>
                          <Badge
                            variant={isOut ? "destructive" : isLow ? "warning" : "success"}
                          >
                            {isOut ? "Agotado" : isLow ? "Bajo" : "Óptimo"}
                          </Badge>
                        </div>
                      </div>

                      {/* 3-metric inline row matching Reference Inventory screen */}
                      <div className="grid grid-cols-3 gap-2 text-xs tabular-nums">
                        <div>
                          <p className="text-[10px] text-[var(--muted-foreground)]">Stock</p>
                          <p className="font-bold">
                            {formatQty(i.quantityOnHand, i.consumptionUnitAbbr)}
                          </p>
                          {equivPurchase !== null && (
                            <p className="text-[10px] text-[var(--muted-foreground)]">
                              ≈ {formatQty(equivPurchase, i.purchaseUnitAbbr)}
                            </p>
                          )}
                        </div>
                        <div>
                          <p className="text-[10px] text-[var(--muted-foreground)]">Mínimo</p>
                          <p className="font-semibold text-[var(--muted-foreground)]">
                            {formatQty(i.minStock, i.consumptionUnitAbbr)}
                          </p>
                        </div>
                        <div>
                          <p className="text-[10px] text-[var(--muted-foreground)]">Valor</p>
                          <p className="font-bold text-[var(--brand)]">
                            {formatUSD(valuation)}
                          </p>
                        </div>
                      </div>
                    </div>
                  </div>

                  <Button
                    size="sm"
                    variant="soft"
                    onClick={() => openMovementModal(i)}
                    className="sm:shrink-0 self-end sm:self-center"
                  >
                    <ArrowDownUp className="h-3.5 w-3.5" />
                    Ajustar
                  </Button>
                </div>
              );
            })}
          </Card>
        )
      ) : movements.length === 0 ? (
        <EmptyState
          icon={History}
          title="Sin movimientos en Kardex"
          description="Cada venta POS, compra o merma quedará registrada aquí de forma inmutable."
        />
      ) : (
        <Card className="rounded-3xl overflow-hidden divide-y divide-[var(--border)]">
          {movements.map((m) => {
            const meta = MOVEMENT_LABELS[m.movement_type] ?? {
              label: m.movement_type,
              variant: "secondary" as const,
            };
            const itemName =
              m.item_type === "ingredient"
                ? m.ingredient?.name ?? "Ingrediente"
                : m.product?.name ?? "Producto";
            const unit =
              m.item_type === "ingredient"
                ? m.ingredient?.consumption_unit?.abbreviation ?? ""
                : "un";
            const delta = Number(m.quantity_delta);

            return (
              <div
                key={m.id}
                className="px-4 sm:px-5 py-3.5 flex items-center justify-between gap-3"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex items-center gap-2">
                    <Badge variant={meta.variant}>{meta.label}</Badge>
                    <span className="text-[11px] text-[var(--muted-foreground)] tabular-nums">
                      {format(new Date(m.created_at), "dd MMM · HH:mm", { locale: es })}
                    </span>
                  </div>
                  <p className="font-bold text-sm truncate">{itemName}</p>
                  {m.notes && (
                    <p className="text-xs text-[var(--muted-foreground)] truncate">
                      {m.notes}
                    </p>
                  )}
                </div>

                <div className="text-right tabular-nums shrink-0">
                  <p
                    className={`font-bold text-sm ${
                      delta >= 0
                        ? "text-emerald-600 dark:text-emerald-400"
                        : "text-red-600 dark:text-red-400"
                    }`}
                  >
                    {delta > 0 ? "+" : ""}
                    {formatQty(delta, unit)}
                  </p>
                  <p className="text-[11px] text-[var(--muted-foreground)]">
                    Saldo: {formatQty(m.balance_after, unit)}
                  </p>
                </div>
              </div>
            );
          })}
        </Card>
      )}

      {/* Movement Bottom Sheet / Modal */}
      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Movimiento de Inventario</DialogTitle>
            <DialogDescription>
              Compras, ajustes, mermas o conteos físicos con trazabilidad automática en Kardex.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSaveMovement} className="space-y-4">
            <div className="space-y-1.5">
              <Label>Ítem</Label>
              <SelectNative
                value={selectedItem ? `${selectedItem.itemType}:${selectedItem.itemId}` : ""}
                onChange={(e) => {
                  const [t, id] = e.target.value.split(":");
                  const found =
                    items.find((i) => i.itemType === t && i.itemId === id) ?? null;
                  setSelectedItem(found);
                }}
              >
                {items.map((i) => (
                  <option
                    key={`${i.itemType}:${i.itemId}`}
                    value={`${i.itemType}:${i.itemId}`}
                  >
                    {i.name} (Actual: {formatQty(i.quantityOnHand, i.consumptionUnitAbbr)})
                  </option>
                ))}
              </SelectNative>
            </div>

            <div className="space-y-1.5">
              <Label>Tipo de movimiento</Label>
              <SelectNative
                value={movementType}
                onChange={(e) =>
                  setMovementType(e.target.value as typeof movementType)
                }
              >
                <option value="purchase_in">Entrada por compra (+)</option>
                <option value="manual_in">Entrada manual (+)</option>
                <option value="manual_out">Salida manual (-)</option>
                <option value="waste">Desperdicio / Merma (-)</option>
                <option value="damaged">Producto dañado (-)</option>
                <option value="expired">Producto vencido (-)</option>
                <option value="physical_count">Inventario físico / Conciliación (=)</option>
              </SelectNative>
            </div>

            {selectedItem &&
              selectedItem.itemType === "ingredient" &&
              selectedItem.conversionFactor > 1 &&
              movementType !== "physical_count" && (
                <label className="flex items-center gap-2 rounded-2xl border border-[var(--border)] bg-[var(--brand-soft)] p-3 text-xs cursor-pointer">
                  <input
                    type="checkbox"
                    checked={usePurchaseUnit}
                    onChange={(e) => setUsePurchaseUnit(e.target.checked)}
                    className="h-4 w-4 accent-[var(--brand)]"
                  />
                  <span>
                    Ingresar en <strong>{selectedItem.purchaseUnitAbbr}</strong> → convierte ×
                    {selectedItem.conversionFactor} a{" "}
                    <strong>{selectedItem.consumptionUnitAbbr}</strong>
                  </span>
                </label>
              )}

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>
                  {movementType === "physical_count"
                    ? `Conteo real (${selectedItem?.consumptionUnitAbbr ?? "un"})`
                    : `Cantidad (${
                        selectedItem &&
                        selectedItem.itemType === "ingredient" &&
                        usePurchaseUnit
                          ? selectedItem.purchaseUnitAbbr
                          : selectedItem?.consumptionUnitAbbr ?? "un"
                      })`}
                </Label>
                <Input
                  type="number"
                  step="0.01"
                  min="0"
                  required
                  className="tabular-nums font-bold"
                  value={inputQty}
                  onChange={(e) => setInputQty(e.target.value)}
                />
              </div>

              {movementType === "purchase_in" && (
                <div className="space-y-1.5">
                  <Label>
                    Costo unit. ($ /{" "}
                    {usePurchaseUnit
                      ? selectedItem?.purchaseUnitAbbr
                      : selectedItem?.consumptionUnitAbbr}
                    )
                  </Label>
                  <Input
                    type="number"
                    step="0.0001"
                    min="0"
                    className="tabular-nums"
                    placeholder="Opcional"
                    value={unitCostUsd}
                    onChange={(e) => setUnitCostUsd(e.target.value)}
                  />
                </div>
              )}
            </div>

            {selectedItem && movementType !== "physical_count" && (
              <div className="rounded-2xl bg-[var(--brand-soft)] p-3 text-xs tabular-nums">
                Impacto exacto en almacén:{" "}
                <strong className="text-[var(--brand-ink)]">
                  {["purchase_in", "manual_in"].includes(movementType) ? "+" : "-"}
                  {formatQty(previewConvertedQty, selectedItem.consumptionUnitAbbr)}
                </strong>
              </div>
            )}

            <div className="space-y-1.5">
              <Label>Motivo / Nota</Label>
              <Input
                placeholder="Ej. Compra factura #102 o merma"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
            </div>

            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setModalOpen(false)}>
                Cancelar
              </Button>
              <Button type="submit" disabled={isPending}>
                {isPending ? "Aplicando..." : "Confirmar"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
