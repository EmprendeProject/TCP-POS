"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  BookOpen,
  Plus,
  Trash2,
  FlaskConical,
  TrendingUp,
  Calculator,
  Edit3,
} from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Label, SelectNative, Textarea } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  calcMarginPct,
  calcSuggestedPrice,
  formatUSD,
  formatVES,
  usdToVes,
} from "@/lib/currency";
import { saveIngredientAction, saveRecipeAction } from "./actions";

export interface UnitRow {
  id: string;
  code: string;
  name: string;
  abbreviation: string;
}

export interface IngredientDetail {
  id: string;
  sku: string | null;
  name: string;
  category_label: string;
  is_packaging: boolean;
  purchase_unit_id: string;
  consumption_unit_id: string;
  conversion_factor: number;
  purchase_unit_cost_usd: number;
  current_unit_cost_usd: number;
  waste_pct: number;
  min_stock: number;
  purchase_unit?: { abbreviation: string; name: string } | null;
  consumption_unit?: { abbreviation: string; name: string } | null;
}

export interface RecipeProductRow {
  id: string;
  name: string;
  product_type: string;
  sale_price_usd: number;
  calculated_cost_usd: number;
  target_margin_pct: number;
  has_recipe: boolean;
  recipes?: {
    id: string;
    yield_qty: number;
    waste_pct: number;
    packaging_cost_usd: number;
    other_direct_costs_usd: number;
    total_cost_usd: number;
    unit_cost_usd: number;
    notes: string | null;
    recipe_items: {
      id: string;
      ingredient_id: string;
      quantity: number;
      waste_pct: number;
      is_packaging: boolean;
    }[];
  }[];
}

export function RecipesView({
  businessId,
  exchangeRate,
  units,
  ingredients,
  products,
}: {
  businessId: string;
  exchangeRate: number;
  units: UnitRow[];
  ingredients: IngredientDetail[];
  products: RecipeProductRow[];
}) {
  const router = useRouter();
  const [tab, setTab] = useState<"recipes" | "ingredients">("recipes");
  const [ingModalOpen, setIngModalOpen] = useState(false);
  const [recipeModalOpen, setRecipeModalOpen] = useState(false);
  const [editingIng, setEditingIng] = useState<IngredientDetail | null>(null);
  const [activeProduct, setActiveProduct] = useState<RecipeProductRow | null>(null);
  const [targetMarginSim, setTargetMarginSim] = useState<number>(60);
  const [isPending, startTransition] = useTransition();

  // Ingredient form state
  const [ingName, setIngName] = useState("");
  const [ingSku, setIngSku] = useState("");
  const [ingCat, setIngCat] = useState("Materia prima");
  const [ingPackaging, setIngPackaging] = useState(false);
  const [purchaseUnitId, setPurchaseUnitId] = useState(units.find((u) => u.code === "kg")?.id ?? units[0]?.id ?? "");
  const [consumptionUnitId, setConsumptionUnitId] = useState(units.find((u) => u.code === "g")?.id ?? units[0]?.id ?? "");
  const [conversionFactor, setConversionFactor] = useState("1000");
  const [purchaseUnitCostUsd, setPurchaseUnitCostUsd] = useState("4.50");
  const [ingMinStock, setIngMinStock] = useState("500");

  // Recipe form state
  const [yieldQty, setYieldQty] = useState("1");
  const [recWastePct, setRecWastePct] = useState("0");
  const [packCost, setPackCost] = useState("0");
  const [otherCost, setOtherCost] = useState("0");
  const [recNotes, setRecNotes] = useState("");
  const [recItems, setRecItems] = useState<
    { ingredient_id: string; quantity: number; waste_pct: number; is_packaging: boolean }[]
  >([]);

  const ingMap = new Map(ingredients.map((i) => [i.id, i]));

  function openNewIngredient() {
    setEditingIng(null);
    setIngName("");
    setIngSku("");
    setIngCat("Materia prima");
    setIngPackaging(false);
    setPurchaseUnitId(units.find((u) => u.code === "kg")?.id ?? units[0]?.id ?? "");
    setConsumptionUnitId(units.find((u) => u.code === "g")?.id ?? units[0]?.id ?? "");
    setConversionFactor("1000");
    setPurchaseUnitCostUsd("5.00");
    setIngMinStock("500");
    setIngModalOpen(true);
  }

  function openEditIngredient(i: IngredientDetail) {
    setEditingIng(i);
    setIngName(i.name);
    setIngSku(i.sku ?? "");
    setIngCat(i.category_label);
    setIngPackaging(i.is_packaging);
    setPurchaseUnitId(i.purchase_unit_id);
    setConsumptionUnitId(i.consumption_unit_id);
    setConversionFactor(String(i.conversion_factor));
    setPurchaseUnitCostUsd(String(i.purchase_unit_cost_usd));
    setIngMinStock(String(i.min_stock));
    setIngModalOpen(true);
  }

  function openEditRecipe(p: RecipeProductRow) {
    setActiveProduct(p);
    const rec = p.recipes?.[0];
    setYieldQty(String(rec?.yield_qty ?? 1));
    setRecWastePct(String(rec?.waste_pct ?? 0));
    setPackCost(String(rec?.packaging_cost_usd ?? 0));
    setOtherCost(String(rec?.other_direct_costs_usd ?? 0));
    setRecNotes(rec?.notes ?? "");
    setRecItems(
      rec?.recipe_items?.length
        ? rec.recipe_items.map((ri) => ({
            ingredient_id: ri.ingredient_id,
            quantity: Number(ri.quantity),
            waste_pct: Number(ri.waste_pct ?? 0),
            is_packaging: Boolean(ri.is_packaging),
          }))
        : ingredients[0]
        ? [
            {
              ingredient_id: ingredients[0].id,
              quantity: 50,
              waste_pct: 0,
              is_packaging: ingredients[0].is_packaging,
            },
          ]
        : []
    );
    setRecipeModalOpen(true);
  }

  function handleSaveIngredient(e: React.FormEvent) {
    e.preventDefault();
    startTransition(async () => {
      const res = await saveIngredientAction({
        id: editingIng?.id,
        businessId,
        sku: ingSku,
        name: ingName,
        categoryLabel: ingCat,
        isPackaging: ingPackaging,
        purchaseUnitId,
        consumptionUnitId,
        conversionFactor: Number(conversionFactor),
        purchaseUnitCostUsd: Number(purchaseUnitCostUsd),
        wastePct: 0,
        minStock: Number(ingMinStock),
      });
      if (res.error) toast.error(res.error);
      else {
        toast.success(
          "Materia prima guardada y costos de recetas actualizados automáticamente (ventas pasadas intactas)."
        );
        setIngModalOpen(false);
        router.refresh();
      }
    });
  }

  function handleSaveRecipe(e: React.FormEvent) {
    e.preventDefault();
    if (!activeProduct) return;
    startTransition(async () => {
      const res = await saveRecipeAction({
        businessId,
        productId: activeProduct.id,
        yieldQty: Number(yieldQty),
        wastePct: Number(recWastePct),
        packagingCostUsd: Number(packCost),
        otherDirectCostsUsd: Number(otherCost),
        notes: recNotes,
        items: recItems,
      });
      if (res.error) toast.error(res.error);
      else {
        toast.success("Ficha técnica y costos recalculados");
        setRecipeModalOpen(false);
        router.refresh();
      }
    });
  }

  // Live preview cost in recipe modal
  const previewIngredientsCost = recItems.reduce((acc, item) => {
    const ing = ingMap.get(item.ingredient_id);
    if (!ing) return acc;
    return acc + item.quantity * (1 + item.waste_pct / 100) * Number(ing.current_unit_cost_usd);
  }, 0);
  const previewTotalCost =
    previewIngredientsCost * (1 + Number(recWastePct || 0) / 100) +
    Number(packCost || 0) +
    Number(otherCost || 0);
  const previewUnitCost = previewTotalCost / Math.max(Number(yieldQty || 1), 0.0001);

  const recipeProducts = products.filter((p) => p.product_type !== "combo");

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Recetas y Costos de Producción</h1>
          <p className="text-sm text-[var(--muted-foreground)]">
            Fichas técnicas precisas, conversión de unidades (kg → g, L → ml) y recálculo automático de márgenes.
          </p>
        </div>
        <Button onClick={openNewIngredient}>
          <Plus className="h-4 w-4" />
          Nueva materia prima / empaque
        </Button>
      </div>

      {/* Tabs & Margin Target Simulator */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="inline-flex rounded-full border border-[var(--border)] bg-[var(--card)] p-1 w-fit shadow-soft">
          <button
            type="button"
            onClick={() => setTab("recipes")}
            className={`rounded-full px-4 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
              tab === "recipes"
                ? "bg-[var(--brand)] text-white"
                : "text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
            }`}
          >
            Fichas Técnicas ({recipeProducts.length})
          </button>
          <button
            type="button"
            onClick={() => setTab("ingredients")}
            className={`rounded-full px-4 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
              tab === "ingredients"
                ? "bg-[var(--brand)] text-white"
                : "text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
            }`}
          >
            Materias Primas ({ingredients.length})
          </button>
        </div>

        {tab === "recipes" && (
          <div className="flex items-center gap-2 text-xs bg-[var(--card)] border border-[var(--border)] rounded-xl px-3 py-2">
            <Calculator className="h-4 w-4 text-[var(--brand)]" />
            <span className="text-[var(--muted-foreground)]">Margen objetivo sugerido:</span>
            <Input
              type="number"
              min="10"
              max="90"
              value={targetMarginSim}
              onChange={(e) => setTargetMarginSim(Number(e.target.value || 60))}
              className="w-16 h-7 text-xs tabular-nums text-center"
            />
            <span className="font-semibold">%</span>
          </div>
        )}
      </div>

      {tab === "recipes" ? (
        recipeProducts.length === 0 ? (
          <EmptyState
            icon={BookOpen}
            title="Aún no hay productos para costear"
            description="Primero crea tus productos en el módulo Productos y combos o carga el catálogo de demostración."
          />
        ) : (
          <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-4">
            {recipeProducts.map((p) => {
              const rec = p.recipes?.[0];
              const unitCost = Number(rec?.unit_cost_usd ?? p.calculated_cost_usd ?? 0);
              const price = Number(p.sale_price_usd);
              const profit = price - unitCost;
              const margin = calcMarginPct(price, unitCost);
              const suggested = calcSuggestedPrice(unitCost, targetMarginSim);

              return (
                <Card key={p.id} className="flex flex-col">
                  <CardHeader className="pb-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <CardTitle className="text-base">{p.name}</CardTitle>
                        <CardDescription className="text-xs mt-0.5">
                          {rec
                            ? `${rec.recipe_items.length} ingrediente(s) · Rinde ${rec.yield_qty} un`
                            : "Sin ficha técnica configurada"}
                        </CardDescription>
                      </div>
                      <Badge
                        variant={
                          margin >= 50 ? "success" : margin >= 30 ? "warning" : "destructive"
                        }
                      >
                        {margin}% margen
                      </Badge>
                    </div>
                  </CardHeader>
                  <CardContent className="flex-1 flex flex-col justify-between space-y-4">
                    {rec && rec.recipe_items.length > 0 ? (
                      <ul className="space-y-1.5 text-xs">
                        {rec.recipe_items.map((ri) => {
                          const ing = ingMap.get(ri.ingredient_id);
                          const itemCost =
                            Number(ri.quantity) *
                            (1 + Number(ri.waste_pct || 0) / 100) *
                            Number(ing?.current_unit_cost_usd ?? 0);
                          return (
                            <li
                              key={ri.id}
                              className="flex items-center justify-between border-b border-[var(--border)]/60 pb-1 last:border-0"
                            >
                              <span className="truncate pr-2">
                                {ing?.name ?? "Insumo"}{" "}
                                {ri.is_packaging && (
                                  <span className="text-[10px] text-[var(--muted-foreground)]">
                                    (Empaque)
                                  </span>
                                )}
                              </span>
                              <span className="tabular-nums text-[var(--muted-foreground)] shrink-0">
                                {Number(ri.quantity)}{" "}
                                {ing?.consumption_unit?.abbreviation ?? "un"} ·{" "}
                                <strong className="text-[var(--foreground)]">
                                  {formatUSD(itemCost)}
                                </strong>
                              </span>
                            </li>
                          );
                        })}
                      </ul>
                    ) : (
                      <p className="text-xs text-[var(--muted-foreground)] italic">
                        Configura la receta para descontar ingredientes y conocer la rentabilidad real.
                      </p>
                    )}

                    <div className="space-y-3">
                      <div className="grid grid-cols-3 gap-2 rounded-xl bg-[var(--muted)]/60 p-2.5 text-xs">
                        <div>
                          <p className="text-[10px] text-[var(--muted-foreground)]">Costo unit.</p>
                          <p className="font-bold tabular-nums">{formatUSD(unitCost)}</p>
                        </div>
                        <div>
                          <p className="text-[10px] text-[var(--muted-foreground)]">Ganancia</p>
                          <p className="font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
                            {formatUSD(profit)}
                          </p>
                        </div>
                        <div>
                          <p className="text-[10px] text-[var(--muted-foreground)]">
                            Sugerido ({targetMarginSim}%)
                          </p>
                          <p className="font-bold text-[var(--brand)] tabular-nums">
                            {formatUSD(suggested)}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center justify-between text-[11px] text-[var(--muted-foreground)]">
                        <span className="tabular-nums">
                          Precio actual: <strong className="text-[var(--foreground)]">{formatUSD(price)}</strong> ({formatVES(usdToVes(price, exchangeRate))})
                        </span>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => openEditRecipe(p)}
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                          {rec ? "Editar ficha" : "Crear ficha"}
                        </Button>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        )
      ) : ingredients.length === 0 ? (
        <EmptyState
          icon={FlaskConical}
          title="Sin materias primas registradas"
          description="Registra tus insumos con su unidad de compra (ej. kg) y unidad de consumo (ej. g) para calcular costos reales."
          action={
            <Button onClick={openNewIngredient}>
              <Plus className="h-4 w-4" />
              Registrar materia prima
            </Button>
          }
        />
      ) : (
        <Card>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[var(--border)] text-left text-xs text-[var(--muted-foreground)]">
                  <th className="p-3.5 font-medium">Insumo / Empaque</th>
                  <th className="p-3.5 font-medium">Conversión</th>
                  <th className="p-3.5 font-medium text-right">Costo Compra</th>
                  <th className="p-3.5 font-medium text-right">Costo Consumo</th>
                  <th className="p-3.5 font-medium text-right">Stock Mín.</th>
                  <th className="p-3.5 font-medium text-right">Acción</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {ingredients.map((i) => (
                  <tr key={i.id} className="hover:bg-[var(--muted)]/40">
                    <td className="p-3.5">
                      <p className="font-medium flex items-center gap-2">
                        {i.name}
                        {i.is_packaging && <Badge variant="secondary">Empaque</Badge>}
                      </p>
                      <p className="text-xs text-[var(--muted-foreground)]">
                        {i.category_label} {i.sku ? `· ${i.sku}` : ""}
                      </p>
                    </td>
                    <td className="p-3.5 text-xs tabular-nums">
                      1 {i.purchase_unit?.abbreviation} ={" "}
                      <strong>{Number(i.conversion_factor)}</strong>{" "}
                      {i.consumption_unit?.abbreviation}
                    </td>
                    <td className="p-3.5 text-right tabular-nums font-medium">
                      {formatUSD(i.purchase_unit_cost_usd)} / {i.purchase_unit?.abbreviation}
                    </td>
                    <td className="p-3.5 text-right tabular-nums text-[var(--muted-foreground)]">
                      ${Number(i.current_unit_cost_usd).toFixed(4)} / {i.consumption_unit?.abbreviation}
                    </td>
                    <td className="p-3.5 text-right tabular-nums text-xs">
                      {Number(i.min_stock)} {i.consumption_unit?.abbreviation}
                    </td>
                    <td className="p-3.5 text-right">
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => openEditIngredient(i)}
                      >
                        <TrendingUp className="h-3.5 w-3.5" />
                        Actualizar costo
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* Ingredient Modal */}
      <Dialog open={ingModalOpen} onOpenChange={setIngModalOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>
              {editingIng ? `Editar: ${editingIng.name}` : "Nueva Materia Prima / Empaque"}
            </DialogTitle>
            <DialogDescription>
              Al cambiar el costo de compra, TCP POS recalcula todas las recetas activas sin alterar ventas pasadas.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSaveIngredient} className="space-y-4">
            <div className="grid sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>Nombre del insumo</Label>
                <Input
                  required
                  placeholder="Ej. Salchicha Polaca"
                  value={ingName}
                  onChange={(e) => setIngName(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Categoría</Label>
                <Input
                  placeholder="Proteínas, Panadería, Empaques..."
                  value={ingCat}
                  onChange={(e) => setIngCat(e.target.value)}
                />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div className="space-y-1.5">
                <Label>Unidad Compra</Label>
                <SelectNative
                  value={purchaseUnitId}
                  onChange={(e) => setPurchaseUnitId(e.target.value)}
                >
                  {units.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name} ({u.abbreviation})
                    </option>
                  ))}
                </SelectNative>
              </div>
              <div className="space-y-1.5">
                <Label>Unidad Consumo</Label>
                <SelectNative
                  value={consumptionUnitId}
                  onChange={(e) => setConsumptionUnitId(e.target.value)}
                >
                  {units.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name} ({u.abbreviation})
                    </option>
                  ))}
                </SelectNative>
              </div>
              <div className="space-y-1.5">
                <Label>Factor Conversión</Label>
                <Input
                  type="number"
                  step="0.0001"
                  min="0.0001"
                  required
                  className="tabular-nums"
                  value={conversionFactor}
                  onChange={(e) => setConversionFactor(e.target.value)}
                />
              </div>
            </div>

            <div className="grid sm:grid-cols-3 gap-3">
              <div className="space-y-1.5">
                <Label>Costo x U. Compra ($)</Label>
                <Input
                  type="number"
                  step="0.01"
                  min="0"
                  required
                  className="tabular-nums font-semibold"
                  value={purchaseUnitCostUsd}
                  onChange={(e) => setPurchaseUnitCostUsd(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Stock mínimo (consumo)</Label>
                <Input
                  type="number"
                  step="1"
                  min="0"
                  className="tabular-nums"
                  value={ingMinStock}
                  onChange={(e) => setIngMinStock(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label>SKU (opcional)</Label>
                <Input
                  placeholder="ING-001"
                  value={ingSku}
                  onChange={(e) => setIngSku(e.target.value)}
                />
              </div>
            </div>

            <div className="rounded-lg bg-[var(--muted)]/60 p-3 text-xs tabular-nums">
              Costo calculado por unidad de consumo:{" "}
              <strong>
                $
                {(
                  Number(purchaseUnitCostUsd || 0) /
                  Math.max(Number(conversionFactor || 1), 0.0001)
                ).toFixed(5)}
              </strong>
            </div>

            <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
              <input
                type="checkbox"
                checked={ingPackaging}
                onChange={(e) => setIngPackaging(e.target.checked)}
                className="h-4 w-4 accent-[var(--brand)]"
              />
              Es un empaque / descartable (permite excluirlo en combos con caja grupal)
            </label>

            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={() => setIngModalOpen(false)}>
                Cancelar
              </Button>
              <Button type="submit" disabled={isPending}>
                {isPending ? "Recalculando..." : "Guardar materia prima"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Recipe Editor Modal */}
      <Dialog open={recipeModalOpen} onOpenChange={setRecipeModalOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Ficha Técnica: {activeProduct?.name}</DialogTitle>
            <DialogDescription>
              Define ingredientes exactos en unidad de consumo, rendimiento y mermas.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSaveRecipe} className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="space-y-1.5">
                <Label>Rendimiento (un)</Label>
                <Input
                  type="number"
                  step="0.1"
                  min="0.1"
                  className="tabular-nums"
                  value={yieldQty}
                  onChange={(e) => setYieldQty(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Merma global (%)</Label>
                <Input
                  type="number"
                  step="0.5"
                  min="0"
                  max="80"
                  className="tabular-nums"
                  value={recWastePct}
                  onChange={(e) => setRecWastePct(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Empaque extra ($)</Label>
                <Input
                  type="number"
                  step="0.01"
                  min="0"
                  className="tabular-nums"
                  value={packCost}
                  onChange={(e) => setPackCost(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Otros costos ($)</Label>
                <Input
                  type="number"
                  step="0.01"
                  min="0"
                  className="tabular-nums"
                  value={otherCost}
                  onChange={(e) => setOtherCost(e.target.value)}
                />
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label>Ingredientes de la receta</Label>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={ingredients.length === 0}
                  onClick={() =>
                    setRecItems((prev) => [
                      ...prev,
                      {
                        ingredient_id: ingredients[0].id,
                        quantity: 1,
                        waste_pct: 0,
                        is_packaging: ingredients[0].is_packaging,
                      },
                    ])
                  }
                >
                  <Plus className="h-3.5 w-3.5" />
                  Añadir ingrediente
                </Button>
              </div>

              <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                {recItems.map((ri, idx) => {
                  const ing = ingMap.get(ri.ingredient_id);
                  const subCost =
                    ri.quantity *
                    (1 + ri.waste_pct / 100) *
                    Number(ing?.current_unit_cost_usd ?? 0);
                  return (
                    <div
                      key={idx}
                      className="grid grid-cols-12 gap-2 items-center rounded-lg bg-[var(--muted)]/50 p-2"
                    >
                      <div className="col-span-5">
                        <SelectNative
                          className="h-9 text-xs"
                          value={ri.ingredient_id}
                          onChange={(e) => {
                            const selected = ingMap.get(e.target.value);
                            const next = [...recItems];
                            next[idx] = {
                              ...next[idx],
                              ingredient_id: e.target.value,
                              is_packaging: Boolean(selected?.is_packaging),
                            };
                            setRecItems(next);
                          }}
                        >
                          {ingredients.map((opt) => (
                            <option key={opt.id} value={opt.id}>
                              {opt.name} ({opt.consumption_unit?.abbreviation})
                            </option>
                          ))}
                        </SelectNative>
                      </div>
                      <div className="col-span-2">
                        <Input
                          type="number"
                          step="0.01"
                          min="0.01"
                          className="h-9 text-xs tabular-nums"
                          value={ri.quantity}
                          onChange={(e) => {
                            const next = [...recItems];
                            next[idx] = { ...next[idx], quantity: Number(e.target.value) };
                            setRecItems(next);
                          }}
                        />
                      </div>
                      <div className="col-span-2">
                        <Input
                          type="number"
                          step="1"
                          min="0"
                          max="80"
                          title="Merma %"
                          placeholder="Merma %"
                          className="h-9 text-xs tabular-nums"
                          value={ri.waste_pct}
                          onChange={(e) => {
                            const next = [...recItems];
                            next[idx] = { ...next[idx], waste_pct: Number(e.target.value) };
                            setRecItems(next);
                          }}
                        />
                      </div>
                      <div className="col-span-2 text-right text-xs font-semibold tabular-nums">
                        {formatUSD(subCost)}
                      </div>
                      <div className="col-span-1 flex justify-end">
                        <button
                          type="button"
                          onClick={() =>
                            setRecItems((prev) => prev.filter((_, i) => i !== idx))
                          }
                          className="p-1.5 text-red-500 hover:bg-red-500/10 rounded-md cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="rounded-xl border border-[var(--border)] bg-[var(--muted)]/50 p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div>
                <p className="text-[var(--muted-foreground)]">Costo unitario estimado</p>
                <p className="text-lg font-bold tabular-nums">{formatUSD(previewUnitCost)}</p>
              </div>
              {activeProduct && (
                <div>
                  <p className="text-[var(--muted-foreground)]">Margen proyectado</p>
                  <p className="text-lg font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
                    {calcMarginPct(Number(activeProduct.sale_price_usd), previewUnitCost)}%
                  </p>
                </div>
              )}
              <div>
                <p className="text-[var(--muted-foreground)]">Sugerido ({targetMarginSim}%)</p>
                <p className="text-lg font-bold text-[var(--brand)] tabular-nums">
                  {formatUSD(calcSuggestedPrice(previewUnitCost, targetMarginSim))}
                </p>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label>Notas de preparación</Label>
              <Textarea
                rows={2}
                value={recNotes}
                onChange={(e) => setRecNotes(e.target.value)}
                placeholder="Instrucciones estándar para cocina..."
              />
            </div>

            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="ghost"
                onClick={() => setRecipeModalOpen(false)}
              >
                Cancelar
              </Button>
              <Button type="submit" disabled={isPending || recItems.length === 0}>
                {isPending ? "Guardando..." : "Guardar ficha técnica"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
