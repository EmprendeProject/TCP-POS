"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  Plus,
  Search,
  Package,
  Layers,
  Tag,
  Edit3,
  Trash2,
  Sparkles,
  CheckCircle2,
  XCircle,
} from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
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
import {
  createCategoryAction,
  saveProductAction,
  toggleProductAvailabilityAction,
} from "./actions";

export interface CategoryRow {
  id: string;
  name: string;
  color: string;
}

export interface IngredientOption {
  id: string;
  name: string;
  current_unit_cost_usd: number;
  consumption_unit?: { abbreviation: string } | null;
}

export interface ComboItemRow {
  id?: string;
  item_type: "product" | "ingredient";
  component_product_id: string | null;
  ingredient_id: string | null;
  quantity: number;
  exclude_component_packaging: boolean;
}

export interface ProductRow {
  id: string;
  category_id: string | null;
  sku: string | null;
  barcode: string | null;
  name: string;
  description: string | null;
  image_url: string | null;
  product_type: "simple" | "combo" | "addon" | "variant";
  sale_price_usd: number;
  calculated_cost_usd: number;
  manual_cost_usd: number;
  target_margin_pct: number;
  has_recipe: boolean;
  track_inventory: boolean;
  min_stock: number;
  is_available: boolean;
  is_active: boolean;
  combo_items?: ComboItemRow[];
  product_addons?: { addon_product_id: string }[];
}

export function ProductsView({
  businessId,
  exchangeRate,
  categories,
  products,
  ingredients,
}: {
  businessId: string;
  exchangeRate: number;
  categories: CategoryRow[];
  products: ProductRow[];
  ingredients: IngredientOption[];
}) {
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [selectedCat, setSelectedCat] = useState<string>("all");
  const [typeFilter, setTypeFilter] = useState<string>("all");
  const [productModalOpen, setProductModalOpen] = useState(false);
  const [catModalOpen, setCatModalOpen] = useState(false);
  const [editing, setEditing] = useState<ProductRow | null>(null);
  const [isPending, startTransition] = useTransition();

  // Category form
  const [catName, setCatName] = useState("");
  const [catColor, setCatColor] = useState("#EA580C");

  // Product form
  const [name, setName] = useState("");
  const [sku, setSku] = useState("");
  const [barcode, setBarcode] = useState("");
  const [description, setDescription] = useState("");
  const [imageUrl, setImageUrl] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [productType, setProductType] = useState<"simple" | "combo" | "addon" | "variant">("simple");
  const [salePriceUsd, setSalePriceUsd] = useState("2.00");
  const [manualCostUsd, setManualCostUsd] = useState("0");
  const [targetMarginPct, setTargetMarginPct] = useState("55");
  const [hasRecipe, setHasRecipe] = useState(false);
  const [trackInventory, setTrackInventory] = useState(true);
  const [minStock, setMinStock] = useState("10");
  const [comboItems, setComboItems] = useState<ComboItemRow[]>([]);
  const [selectedAddonIds, setSelectedAddonIds] = useState<string[]>([]);

  const addonsCatalog = useMemo(
    () => products.filter((p) => p.product_type === "addon" && p.is_active),
    [products]
  );

  const simpleCatalog = useMemo(
    () => products.filter((p) => p.product_type !== "combo" && p.id !== editing?.id),
    [products, editing]
  );

  const filtered = useMemo(() => {
    return products.filter((p) => {
      if (selectedCat !== "all" && p.category_id !== selectedCat) return false;
      if (typeFilter !== "all" && p.product_type !== typeFilter) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        return (
          p.name.toLowerCase().includes(q) ||
          (p.sku ?? "").toLowerCase().includes(q) ||
          (p.barcode ?? "").toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [products, selectedCat, typeFilter, search]);

  function openNewProduct(defaultType: "simple" | "combo" | "addon" = "simple") {
    setEditing(null);
    setName("");
    setSku("");
    setBarcode("");
    setDescription("");
    setImageUrl("");
    setCategoryId(categories[0]?.id ?? "");
    setProductType(defaultType);
    setSalePriceUsd(defaultType === "combo" ? "15.00" : "2.00");
    setManualCostUsd("0");
    setTargetMarginPct("55");
    setHasRecipe(false);
    setTrackInventory(defaultType !== "combo");
    setMinStock("10");
    setComboItems([]);
    setSelectedAddonIds([]);
    setProductModalOpen(true);
  }

  function openEditProduct(p: ProductRow) {
    setEditing(p);
    setName(p.name);
    setSku(p.sku ?? "");
    setBarcode(p.barcode ?? "");
    setDescription(p.description ?? "");
    setImageUrl(p.image_url ?? "");
    setCategoryId(p.category_id ?? "");
    setProductType(p.product_type);
    setSalePriceUsd(String(p.sale_price_usd));
    setManualCostUsd(String(p.manual_cost_usd));
    setTargetMarginPct(String(p.target_margin_pct || 55));
    setHasRecipe(p.has_recipe);
    setTrackInventory(p.track_inventory);
    setMinStock(String(p.min_stock ?? 0));
    setComboItems(p.combo_items ?? []);
    setSelectedAddonIds((p.product_addons ?? []).map((a) => a.addon_product_id));
    setProductModalOpen(true);
  }

  function addComboRow(kind: "product" | "ingredient") {
    setComboItems((prev) => [
      ...prev,
      {
        item_type: kind,
        component_product_id: kind === "product" ? (simpleCatalog[0]?.id ?? null) : null,
        ingredient_id: kind === "ingredient" ? (ingredients[0]?.id ?? null) : null,
        quantity: 1,
        exclude_component_packaging: kind === "product",
      },
    ]);
  }

  function handleSaveCategory(e: React.FormEvent) {
    e.preventDefault();
    startTransition(async () => {
      const res = await createCategoryAction({
        businessId,
        name: catName,
        color: catColor,
      });
      if (res.error) toast.error(res.error);
      else {
        toast.success("Categoría creada");
        setCatName("");
        setCatModalOpen(false);
        router.refresh();
      }
    });
  }

  function handleSaveProduct(e: React.FormEvent) {
    e.preventDefault();
    startTransition(async () => {
      const res = await saveProductAction({
        id: editing?.id,
        businessId,
        categoryId: categoryId || null,
        sku,
        barcode,
        name,
        description,
        imageUrl,
        productType,
        salePriceUsd: Number(salePriceUsd),
        manualCostUsd: Number(manualCostUsd),
        targetMarginPct: Number(targetMarginPct),
        hasRecipe: productType === "combo" ? false : hasRecipe,
        trackInventory: productType === "combo" || hasRecipe ? false : trackInventory,
        minStock: Number(minStock),
        isAvailable: editing ? editing.is_available : true,
        isActive: true,
        comboItems: productType === "combo" ? comboItems : undefined,
        addonIds: selectedAddonIds,
      });
      if (res.error) toast.error(res.error);
      else {
        toast.success(editing ? "Producto actualizado" : "Producto creado");
        setProductModalOpen(false);
        router.refresh();
      }
    });
  }

  function handleToggleAvailable(p: ProductRow) {
    startTransition(async () => {
      const res = await toggleProductAvailabilityAction(
        businessId,
        p.id,
        !p.is_available
      );
      if (res.error) toast.error(res.error);
      else router.refresh();
    });
  }

  const catMap = new Map(categories.map((c) => [c.id, c]));

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Productos y Combos</h1>
          <p className="text-sm text-[var(--muted-foreground)]">
            Administra tu carta, precios duales (USD / Bs.), combos anti-doble-descuento y adicionales.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="soft" size="sm" onClick={() => setCatModalOpen(true)}>
            <Tag className="h-4 w-4" />
            Categoría
          </Button>
          <Button variant="soft" size="sm" onClick={() => openNewProduct("combo")}>
            <Layers className="h-4 w-4" />
            Combo
          </Button>
          <Button size="sm" onClick={() => openNewProduct("simple")}>
            <Plus className="h-4 w-4" />
            Producto
          </Button>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-col md:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="h-4 w-4 text-[var(--muted-foreground)] absolute left-4 top-3.5" />
          <Input
            placeholder="Buscar por nombre, SKU o código de barras..."
            className="pl-11 rounded-full shadow-soft"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <SelectNative
          className="md:w-48"
          value={selectedCat}
          onChange={(e) => setSelectedCat(e.target.value)}
        >
          <option value="all">Todas las categorías</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </SelectNative>
        <SelectNative
          className="md:w-44"
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value)}
        >
          <option value="all">Todos los tipos</option>
          <option value="simple">Individuales</option>
          <option value="combo">Combos</option>
          <option value="addon">Adicionales</option>
        </SelectNative>
      </div>

      {/* Product Grid */}
      {filtered.length === 0 ? (
        <EmptyState
          icon={Package}
          title="No hay productos registrados"
          description="Crea tu primer producto individual, combo o adicional, o activa el catálogo demo desde Configuración para probar el sistema."
          action={
            <Button onClick={() => openNewProduct("simple")}>
              <Plus className="h-4 w-4" />
              Crear primer producto
            </Button>
          }
        />
      ) : (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {filtered.map((p) => {
            const cat = p.category_id ? catMap.get(p.category_id) : null;
            const cost = Number(p.calculated_cost_usd || p.manual_cost_usd || 0);
            const price = Number(p.sale_price_usd);
            const margin = calcMarginPct(price, cost);
            const profit = price - cost;
            const ves = usdToVes(price, exchangeRate);

            return (
              <Card key={p.id} className="overflow-hidden flex flex-col">
                <div className="p-4 flex-1 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-3 min-w-0">
                      {p.image_url ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={p.image_url}
                          alt={p.name}
                          className="h-11 w-11 rounded-xl object-cover border border-[var(--border)] shrink-0"
                        />
                      ) : (
                        <div
                          className="h-11 w-11 rounded-xl flex items-center justify-center font-bold text-white shrink-0 text-sm"
                          style={{ backgroundColor: cat?.color || "var(--brand)" }}
                        >
                          {p.name.slice(0, 2).toUpperCase()}
                        </div>
                      )}
                      <div className="min-w-0">
                        <h3 className="font-semibold text-sm leading-tight truncate">
                          {p.name}
                        </h3>
                        <p className="text-[11px] text-[var(--muted-foreground)] truncate">
                          {cat?.name ?? "Sin categoría"} {p.sku ? `· ${p.sku}` : ""}
                        </p>
                      </div>
                    </div>
                    <Badge
                      variant={
                        p.product_type === "combo"
                          ? "brand"
                          : p.product_type === "addon"
                          ? "info"
                          : "secondary"
                      }
                      className="shrink-0"
                    >
                      {p.product_type === "combo"
                        ? "Combo"
                        : p.product_type === "addon"
                        ? "Extra"
                        : "Simple"}
                    </Badge>
                  </div>

                  {p.description && (
                    <p className="text-xs text-[var(--muted-foreground)] line-clamp-2">
                      {p.description}
                    </p>
                  )}

                  <div className="grid grid-cols-2 gap-2 rounded-lg bg-[var(--muted)]/60 p-2.5 text-xs">
                    <div>
                      <p className="text-[10px] text-[var(--muted-foreground)]">Precio venta</p>
                      <p className="font-bold text-sm tabular-nums">{formatUSD(price)}</p>
                      <p className="text-[11px] text-[var(--muted-foreground)] tabular-nums">
                        {formatVES(ves)}
                      </p>
                    </div>
                    <div>
                      <p className="text-[10px] text-[var(--muted-foreground)]">Costo & Margen</p>
                      <p className="font-semibold tabular-nums">{formatUSD(cost)}</p>
                      <p
                        className={`text-[11px] font-semibold tabular-nums ${
                          margin >= 45
                            ? "text-emerald-600 dark:text-emerald-400"
                            : margin >= 25
                            ? "text-amber-600 dark:text-amber-400"
                            : "text-red-600 dark:text-red-400"
                        }`}
                      >
                        {margin}% ({formatUSD(profit)})
                      </p>
                    </div>
                  </div>

                  {p.product_type === "combo" && p.combo_items && p.combo_items.length > 0 && (
                    <p className="text-[11px] text-[var(--muted-foreground)]">
                      Compuesto por <strong>{p.combo_items.length}</strong> elemento(s) con control anti-doble-descuento.
                    </p>
                  )}
                </div>

                <CardContent className="px-4 py-3 border-t border-[var(--border)] flex items-center justify-between gap-2 bg-[var(--muted)]/20">
                  <button
                    type="button"
                    onClick={() => handleToggleAvailable(p)}
                    disabled={isPending}
                    className={`inline-flex items-center gap-1 text-xs font-medium cursor-pointer ${
                      p.is_available
                        ? "text-emerald-600 dark:text-emerald-400"
                        : "text-[var(--muted-foreground)]"
                    }`}
                  >
                    {p.is_available ? (
                      <>
                        <CheckCircle2 className="h-3.5 w-3.5" /> Disponible
                      </>
                    ) : (
                      <>
                        <XCircle className="h-3.5 w-3.5" /> Pausado
                      </>
                    )}
                  </button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => openEditProduct(p)}
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                    Editar
                  </Button>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {/* Category Modal */}
      <Dialog open={catModalOpen} onOpenChange={setCatModalOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Nueva Categoría</DialogTitle>
            <DialogDescription>
              Organiza tu menú en POS y reportes de rentabilidad.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSaveCategory} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="cat-name">Nombre</Label>
              <Input
                id="cat-name"
                required
                placeholder="Ej. Combos Perreros"
                value={catName}
                onChange={(e) => setCatName(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="cat-color">Color identificador</Label>
              <div className="flex items-center gap-2">
                <input
                  id="cat-color"
                  type="color"
                  value={catColor}
                  onChange={(e) => setCatColor(e.target.value)}
                  className="h-10 w-14 rounded-lg border border-[var(--border)] cursor-pointer"
                />
                <Input value={catColor} onChange={(e) => setCatColor(e.target.value)} />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={() => setCatModalOpen(false)}>
                Cancelar
              </Button>
              <Button type="submit" disabled={isPending}>
                Guardar categoría
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Create/Edit Product or Combo Modal */}
      <Dialog open={productModalOpen} onOpenChange={setProductModalOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>
              {editing ? `Editar: ${editing.name}` : "Nuevo Producto / Combo"}
            </DialogTitle>
            <DialogDescription>
              Define precios en USD (conversión automática a Bs.), receta o composición de combo.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSaveProduct} className="space-y-4">
            <div className="grid sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>Nombre</Label>
                <Input
                  required
                  placeholder="Ej. Combo 10 Perros Clásicos"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Tipo</Label>
                <SelectNative
                  value={productType}
                  onChange={(e) =>
                    setProductType(
                      e.target.value as "simple" | "combo" | "addon" | "variant"
                    )
                  }
                >
                  <option value="simple">Producto individual</option>
                  <option value="combo">Combo / Promoción compuesta</option>
                  <option value="addon">Adicional / Extra</option>
                </SelectNative>
              </div>
            </div>

            <div className="grid sm:grid-cols-3 gap-3">
              <div className="space-y-1.5">
                <Label>Categoría</Label>
                <SelectNative
                  value={categoryId}
                  onChange={(e) => setCategoryId(e.target.value)}
                >
                  <option value="">Sin categoría</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </SelectNative>
              </div>
              <div className="space-y-1.5">
                <Label>SKU</Label>
                <Input
                  placeholder="TCP-001"
                  value={sku}
                  onChange={(e) => setSku(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Código de barras (opcional)</Label>
                <Input
                  placeholder="759000..."
                  value={barcode}
                  onChange={(e) => setBarcode(e.target.value)}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label>Descripción</Label>
              <Textarea
                rows={2}
                placeholder="Ingredientes destacados o detalle del combo"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <Label>URL de fotografía (opcional)</Label>
              <Input
                placeholder="https://..."
                value={imageUrl}
                onChange={(e) => setImageUrl(e.target.value)}
              />
            </div>

            <div className="grid sm:grid-cols-3 gap-3">
              <div className="space-y-1.5">
                <Label>Precio de venta ($ USD)</Label>
                <Input
                  type="number"
                  step="0.01"
                  min="0"
                  required
                  className="tabular-nums font-semibold"
                  value={salePriceUsd}
                  onChange={(e) => setSalePriceUsd(e.target.value)}
                />
                <p className="text-[11px] text-[var(--muted-foreground)] tabular-nums">
                  Equivalente: {formatVES(usdToVes(Number(salePriceUsd || 0), exchangeRate))}
                </p>
              </div>
              <div className="space-y-1.5">
                <Label>Margen objetivo (%)</Label>
                <Input
                  type="number"
                  step="1"
                  min="1"
                  max="95"
                  className="tabular-nums"
                  value={targetMarginPct}
                  onChange={(e) => setTargetMarginPct(e.target.value)}
                />
                {editing && Number(editing.calculated_cost_usd) > 0 && (
                  <p className="text-[11px] text-[var(--brand)] tabular-nums flex items-center gap-1">
                    <Sparkles className="h-3 w-3" />
                    Sugerido:{" "}
                    {formatUSD(
                      calcSuggestedPrice(
                        Number(editing.calculated_cost_usd),
                        Number(targetMarginPct || 55)
                      )
                    )}
                  </p>
                )}
              </div>
              {productType !== "combo" && !hasRecipe && (
                <div className="space-y-1.5">
                  <Label>Costo unitario ($ USD)</Label>
                  <Input
                    type="number"
                    step="0.01"
                    min="0"
                    className="tabular-nums"
                    value={manualCostUsd}
                    onChange={(e) => setManualCostUsd(e.target.value)}
                  />
                </div>
              )}
            </div>

            {productType !== "combo" && (
              <div className="rounded-xl border border-[var(--border)] bg-[var(--muted)]/40 p-3.5 space-y-2.5 text-xs">
                <label className="flex items-center gap-2 cursor-pointer font-medium">
                  <input
                    type="checkbox"
                    checked={hasRecipe}
                    onChange={(e) => {
                      setHasRecipe(e.target.checked);
                      if (e.target.checked) setTrackInventory(false);
                    }}
                    className="h-4 w-4 accent-[var(--brand)]"
                  />
                  Este producto usa Receta (descuenta ingredientes automáticamente en cada venta)
                </label>
                {!hasRecipe && (
                  <div className="flex flex-wrap items-center gap-4 pt-1">
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={trackInventory}
                        onChange={(e) => setTrackInventory(e.target.checked)}
                        className="h-4 w-4 accent-[var(--brand)]"
                      />
                      Controlar stock directo por SKU (recomendado para productos retail)
                    </label>
                    {trackInventory && (
                      <div className="flex items-center gap-2">
                        <Label>Stock mínimo:</Label>
                        <Input
                          type="number"
                          className="w-20 h-8"
                          value={minStock}
                          onChange={(e) => setMinStock(e.target.value)}
                        />
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Combo Composition Builder */}
            {productType === "combo" && (
              <div className="rounded-xl border border-[var(--border)] p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h4 className="text-sm font-semibold">Composición del Combo</h4>
                    <p className="text-xs text-[var(--muted-foreground)]">
                      Al venderse, el motor explota recetas sin descontar dos veces ingredientes ni empaques.
                    </p>
                  </div>
                  <div className="flex gap-1.5">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => addComboRow("product")}
                    >
                      + Producto
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => addComboRow("ingredient")}
                    >
                      + Empaque/Insumo
                    </Button>
                  </div>
                </div>

                {comboItems.length === 0 ? (
                  <p className="text-xs text-[var(--muted-foreground)] text-center py-3">
                    Agrega los productos o empaques que conforman este combo.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {comboItems.map((ci, idx) => (
                      <div
                        key={idx}
                        className="grid grid-cols-12 gap-2 items-center rounded-lg bg-[var(--muted)]/50 p-2"
                      >
                        <div className="col-span-5">
                          {ci.item_type === "product" ? (
                            <SelectNative
                              className="h-9 text-xs"
                              value={ci.component_product_id ?? ""}
                              onChange={(e) => {
                                const next = [...comboItems];
                                next[idx] = {
                                  ...next[idx],
                                  component_product_id: e.target.value,
                                };
                                setComboItems(next);
                              }}
                            >
                              {simpleCatalog.map((sp) => (
                                <option key={sp.id} value={sp.id}>
                                  {sp.name}
                                </option>
                              ))}
                            </SelectNative>
                          ) : (
                            <SelectNative
                              className="h-9 text-xs"
                              value={ci.ingredient_id ?? ""}
                              onChange={(e) => {
                                const next = [...comboItems];
                                next[idx] = {
                                  ...next[idx],
                                  ingredient_id: e.target.value,
                                };
                                setComboItems(next);
                              }}
                            >
                              {ingredients.map((ing) => (
                                <option key={ing.id} value={ing.id}>
                                  {ing.name} ({ing.consumption_unit?.abbreviation ?? "un"})
                                </option>
                              ))}
                            </SelectNative>
                          )}
                        </div>
                        <div className="col-span-2">
                          <Input
                            type="number"
                            step="0.01"
                            min="0.01"
                            className="h-9 text-xs tabular-nums"
                            value={ci.quantity}
                            onChange={(e) => {
                              const next = [...comboItems];
                              next[idx] = { ...next[idx], quantity: Number(e.target.value) };
                              setComboItems(next);
                            }}
                          />
                        </div>
                        <div className="col-span-4 text-[11px]">
                          {ci.item_type === "product" ? (
                            <label className="flex items-center gap-1.5 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={ci.exclude_component_packaging}
                                onChange={(e) => {
                                  const next = [...comboItems];
                                  next[idx] = {
                                    ...next[idx],
                                    exclude_component_packaging: e.target.checked,
                                  };
                                  setComboItems(next);
                                }}
                              />
                              <span>Omitir empaque indiv.</span>
                            </label>
                          ) : (
                            <span className="text-[var(--muted-foreground)]">Insumo directo</span>
                          )}
                        </div>
                        <div className="col-span-1 flex justify-end">
                          <button
                            type="button"
                            onClick={() =>
                              setComboItems((prev) => prev.filter((_, i) => i !== idx))
                            }
                            className="p-1.5 text-red-500 hover:bg-red-500/10 rounded-md cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Allowed Addons */}
            {productType !== "addon" && addonsCatalog.length > 0 && (
              <div className="space-y-1.5">
                <Label>Adicionales permitidos en POS</Label>
                <div className="flex flex-wrap gap-2">
                  {addonsCatalog.map((addon) => {
                    const active = selectedAddonIds.includes(addon.id);
                    return (
                      <button
                        key={addon.id}
                        type="button"
                        onClick={() =>
                          setSelectedAddonIds((prev) =>
                            active
                              ? prev.filter((id) => id !== addon.id)
                              : [...prev, addon.id]
                          )
                        }
                        className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium cursor-pointer transition-colors ${
                          active
                            ? "border-[var(--brand)] bg-[color-mix(in_srgb,var(--brand)_12%,transparent)] text-[var(--brand)]"
                            : "border-[var(--border)] text-[var(--muted-foreground)]"
                        }`}
                      >
                        + {addon.name} ({formatUSD(addon.sale_price_usd)})
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="ghost"
                onClick={() => setProductModalOpen(false)}
              >
                Cancelar
              </Button>
              <Button type="submit" disabled={isPending}>
                {isPending ? "Guardando..." : "Guardar producto"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
