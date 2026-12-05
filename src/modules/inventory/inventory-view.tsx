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

const MOVEMENT_LABELS: Record<string, { label: string; variant: "success" | "destructive" | "warning" | "info" | "secondary" }> = {
  sale_deduction: { label: "Venta POS", variant: "secondary" },
  sale_return: { label: "Devolución", variant: "info" },
  purchase_in: { label: "Compra", variant: "success" },
  manual_in: { label: "Entrada manual", variant: "success" },
  manual_out: { label: "Salida manual", variant: "warning" },
  waste: { label: "Desperdicio / Merma", variant: "destructive" },
  damaged: { label: "Dañado", variant: "destructive" },
  expired: { label: "Vencido", variant: "destructive" },
  physical_count: { label: "Conteo físico", variant: "info" },
  transfer_in: { label: "Transferencia (+)", variant: "info" },
  transfer_out: { label: "Transferencia (-)", variant: "warning" },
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
    const lowCount = items.filter((i) => i.minStock > 0 && i.quantityOnHand <= i.minStock).length;
    return { totalValuation, lowCount, totalRefs: items.length };
  }, [items]);

  const filteredItems = useMemo(() => {
    return items.filter((i) => {
      if (filterMode === "low" && !(i.minStock > 0 && i.quantityOnHand <= i.minStock)) return false;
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
        toast.success("Inventario actualizado y movimiento registrado en Kardex");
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
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Inventario Inteligente</h1>
          <p className="text-sm text-[var(--muted-foreground)]">
            Almacén activo: <strong>{warehouseName}</strong> · Conversión automática compra → consumo, control de mermas y valoración real.
          </p>
        </div>
        {items.length > 0 && (
          <Button onClick={() => openMovementModal(items[0])}>
            <Plus className="h-4 w-4" />
            Registrar movimiento
          </Button>
        )}
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Card>
          <CardContent className="p-4 space-y-1">
            <p className="text-xs text-[var(--muted-foreground)] flex items-center gap-1.5">
              <DollarSign className="h-3.5 w-3.5 text-emerald-600" />
              Valoración Inventario
            </p>
            <p className="text-xl font-bold tabular-nums">{formatUSD(stats.totalValuation)}</p>
            <p className="text-xs text-[var(--muted-foreground)] tabular-nums">
              {formatVES(usdToVes(stats.totalValuation, exchangeRate))}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4 space-y-1">
            <p className="text-xs text-[var(--muted-foreground)] flex items-center gap-1.5">
              <AlertTriangle className="h-3.5 w-3.5 text-amber-600" />
              Alertas Stock Bajo
            </p>
            <p className="text-xl font-bold tabular-nums text-amber-600 dark:text-amber-400">
              {stats.lowCount}
            </p>
            <p className="text-xs text-[var(--muted-foreground)]">Requieren reposición</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4 space-y-1">
            <p className="text-xs text-[var(--muted-foreground)] flex items-center gap-1.5">
              <Boxes className="h-3.5 w-3.5 text-[var(--brand)]" />
              Ítems Controlados
            </p>
            <p className="text-xl font-bold tabular-nums">{stats.totalRefs}</p>
            <p className="text-xs text-[var(--muted-foreground)]">Materias primas y terminados</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4 space-y-1">
            <p className="text-xs text-[var(--muted-foreground)] flex items-center gap-1.5">
              <History className="h-3.5 w-3.5 text-blue-600" />
              Movimientos Kardex
            </p>
            <p className="text-xl font-bold tabular-nums">{movements.length}</p>
            <p className="text-xs text-[var(--muted-foreground)]">Últimos registros auditados</p>
          </CardContent>
        </Card>
      </div>

      {/* Tabs & Filters */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="inline-flex rounded-xl border border-[var(--border)] bg-[var(--card)] p-1 w-fit">
          <button
            type="button"
            onClick={() => setTab("stock")}
            className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold cursor-pointer ${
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
            className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold cursor-pointer ${
              tab === "kardex"
                ? "bg-[var(--brand)] text-white"
                : "text-[var(--muted-foreground)]"
            }`}
          >
            Historial Kardex ({movements.length})
          </button>
        </div>

        {tab === "stock" && (
          <div className="flex flex-col sm:flex-row gap-2 flex-1 md:max-w-lg">
            <div className="relative flex-1">
              <Search className="h-4 w-4 text-[var(--muted-foreground)] absolute left-3 top-3" />
              <Input
                placeholder="Buscar insumo o producto..."
                className="pl-9"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <SelectNative
              className="sm:w-44"
              value={filterMode}
              onChange={(e) =>
                setFilterMode(
                  e.target.value as "all" | "low" | "ingredient" | "product"
                )
              }
            >
              <option value="all">Todos</option>
              <option value="low">Solo stock bajo</option>
              <option value="ingredient">Materias primas</option>
              <option value="product">Productos terminados</option>
            </SelectNative>
          </div>
        )}
      </div>

      {tab === "stock" ? (
        filteredItems.length === 0 ? (
          <EmptyState
            icon={Boxes}
            title="Sin ítems en inventario"
            description="Crea materias primas en Recetas y Costos o productos terminados con control de inventario para ver sus existencias."
          />
        ) : (
          <Card>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-[var(--border)] text-left text-xs text-[var(--muted-foreground)]">
                    <th className="p-3.5 font-medium">Ítem</th>
                    <th className="p-3.5 font-medium">Tipo</th>
                    <th className="p-3.5 font-medium text-right">Stock Actual</th>
                    <th className="p-3.5 font-medium text-right">Stock Mín.</th>
                    <th className="p-3.5 font-medium text-right">Valoración</th>
                    <th className="p-3.5 font-medium text-center">Estado</th>
                    <th className="p-3.5 font-medium text-right">Acción</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)]">
                  {filteredItems.map((i) => {
                    const isOut = i.quantityOnHand <= 0;
                    const isLow = i.minStock > 0 && i.quantityOnHand <= i.minStock;
                    const equivPurchase =
                      i.conversionFactor > 1
                        ? i.quantityOnHand / i.conversionFactor
                        : null;
                    const valuation = Math.max(i.quantityOnHand, 0) * i.avgUnitCostUsd;

                    return (
                      <tr key={`${i.itemType}-${i.itemId}`} className="hover:bg-[var(--muted)]/40">
                        <td className="p-3.5">
                          <p className="font-medium">{i.name}</p>
                          <p className="text-xs text-[var(--muted-foreground)]">
                            {i.categoryLabel} {i.sku ? `· ${i.sku}` : ""}
                          </p>
                        </td>
                        <td className="p-3.5">
                          <Badge variant="secondary">
                            {i.itemType === "ingredient" ? "Insumo" : "Terminado"}
                          </Badge>
                        </td>
                        <td className="p-3.5 text-right tabular-nums">
                          <p className="font-bold">
                            {formatQty(i.quantityOnHand, i.consumptionUnitAbbr)}
                          </p>
                          {equivPurchase !== null && (
                            <p className="text-[11px] text-[var(--muted-foreground)]">
                              ≈ {formatQty(equivPurchase, i.purchaseUnitAbbr)}
                            </p>
                          )}
                        </td>
                        <td className="p-3.5 text-right tabular-nums text-xs text-[var(--muted-foreground)]">
                          {formatQty(i.minStock, i.consumptionUnitAbbr)}
                        </td>
                        <td className="p-3.5 text-right tabular-nums font-medium">
                          {formatUSD(valuation)}
                        </td>
                        <td className="p-3.5 text-center">
                          <Badge
                            variant={
                              isOut ? "destructive" : isLow ? "warning" : "success"
                            }
                          >
                            {isOut ? "Agotado" : isLow ? "Bajo" : "Óptimo"}
                          </Badge>
                        </td>
                        <td className="p-3.5 text-right">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => openMovementModal(i)}
                          >
                            <ArrowDownUp className="h-3.5 w-3.5" />
                            Ajustar
                          </Button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>
        )
      ) : movements.length === 0 ? (
        <EmptyState
          icon={History}
          title="Sin movimientos de inventario aún"
          description="Cada venta POS, compra, ajuste o merma quedará registrada aquí de forma inmutable."
        />
      ) : (
        <Card>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[var(--border)] text-left text-xs text-[var(--muted-foreground)]">
                  <th className="p-3.5 font-medium">Fecha</th>
                  <th className="p-3.5 font-medium">Ítem</th>
                  <th className="p-3.5 font-medium">Movimiento</th>
                  <th className="p-3.5 font-medium text-right">Variación</th>
                  <th className="p-3.5 font-medium text-right">Saldo Final</th>
                  <th className="p-3.5 font-medium">Nota / Referencia</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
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
                    <tr key={m.id} className="hover:bg-[var(--muted)]/40">
                      <td className="p-3.5 text-xs text-[var(--muted-foreground)] whitespace-nowrap tabular-nums">
                        {format(new Date(m.created_at), "dd MMM HH:mm", { locale: es })}
                      </td>
                      <td className="p-3.5 font-medium">{itemName}</td>
                      <td className="p-3.5">
                        <Badge variant={meta.variant}>{meta.label}</Badge>
                      </td>
                      <td
                        className={`p-3.5 text-right font-semibold tabular-nums ${
                          delta >= 0
                            ? "text-emerald-600 dark:text-emerald-400"
                            : "text-red-600 dark:text-red-400"
                        }`}
                      >
                        {delta > 0 ? "+" : ""}
                        {formatQty(delta, unit)}
                      </td>
                      <td className="p-3.5 text-right tabular-nums text-xs">
                        {formatQty(m.balance_after, unit)}
                      </td>
                      <td className="p-3.5 text-xs text-[var(--muted-foreground)] max-w-xs truncate">
                        {m.notes || "—"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* Movement Modal */}
      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Movimiento de Inventario</DialogTitle>
            <DialogDescription>
              Registra compras, ajustes, mermas o conteos físicos con trazabilidad completa en Kardex.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSaveMovement} className="space-y-4">
            <div className="space-y-1.5">
              <Label>Ítem</Label>
              <SelectNative
                value={selectedItem ? `${selectedItem.itemType}:${selectedItem.itemId}` : ""}
                onChange={(e) => {
                  const [t, id] = e.target.value.split(":");
                  const found = items.find((i) => i.itemType === t && i.itemId === id) ?? null;
                  setSelectedItem(found);
                }}
              >
                {items.map((i) => (
                  <option key={`${i.itemType}:${i.itemId}`} value={`${i.itemType}:${i.itemId}`}>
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
                <label className="flex items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--muted)]/50 p-2.5 text-xs cursor-pointer">
                  <input
                    type="checkbox"
                    checked={usePurchaseUnit}
                    onChange={(e) => setUsePurchaseUnit(e.target.checked)}
                    className="h-4 w-4 accent-[var(--brand)]"
                  />
                  <span>
                    Ingresar en unidad de compra (<strong>{selectedItem.purchaseUnitAbbr}</strong>) → convierte ×{selectedItem.conversionFactor} a{" "}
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
                  className="tabular-nums font-semibold"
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
              <div className="rounded-lg bg-[var(--muted)]/60 p-2.5 text-xs tabular-nums">
                Impacto exacto en almacén:{" "}
                <strong>
                  {["purchase_in", "manual_in"].includes(movementType) ? "+" : "-"}
                  {formatQty(previewConvertedQty, selectedItem.consumptionUnitAbbr)}
                </strong>
              </div>
            )}

            <div className="space-y-1.5">
              <Label>Motivo / Nota</Label>
              <Input
                placeholder="Ej. Compra factura #102 o merma fin de turno"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
            </div>

            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={() => setModalOpen(false)}>
                Cancelar
              </Button>
              <Button type="submit" disabled={isPending}>
                {isPending ? "Aplicando..." : "Confirmar movimiento"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
