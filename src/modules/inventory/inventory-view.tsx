"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { format } from "date-fns";
import { es } from "date-fns/locale";
import {
  AlertCircle,
  ArrowDownUp,
  Boxes,
  History,
  Layers,
  Package,
  Pencil,
  PlusCircle,
  Search,
  SlidersHorizontal,
  X,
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
import {
  adjustInventoryAction,
  quickCreateRetailProductAction,
  quickUpdateRetailProductAction,
} from "./actions";

export interface CategoryOption {
  id: string;
  name: string;
  color: string;
}

export interface ProductInventoryItem {
  id: string;
  sku: string | null;
  name: string;
  imageUrl: string | null;
  categoryId: string | null;
  categoryName: string;
  categoryColor: string;
  productType: "simple" | "combo" | "addon" | "variant";
  salePriceUsd: number;
  unitCostUsd: number;
  trackInventory: boolean;
  hasRecipe: boolean;
  quantityOnHand: number;
  minStock: number;
  isAvailable: boolean;
}

export interface IngredientStockItem {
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

type SortKey = "name_asc" | "stock_low" | "price_desc";
type MovementTypeOpt =
  | "purchase_in"
  | "manual_in"
  | "manual_out"
  | "waste"
  | "damaged"
  | "expired"
  | "physical_count";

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

function getInitials(name: string) {
  const parts = name.trim().split(/\s+/);
  if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  return name.slice(0, 2).toUpperCase();
}

function formatStockNumber(n: number) {
  return Number.isInteger(n) ? String(n) : Number(n.toFixed(2)).toString();
}

export function InventoryView({
  businessId,
  branchId,
  warehouseId,
  warehouseName,
  exchangeRate,
  categories,
  products,
  ingredients,
  movements,
}: {
  businessId: string;
  branchId: string;
  warehouseId: string;
  warehouseName: string;
  exchangeRate: number;
  categories: CategoryOption[];
  products: ProductInventoryItem[];
  ingredients: IngredientStockItem[];
  movements: MovementRow[];
}) {
  const router = useRouter();
  const [section, setSection] = useState<"products" | "ingredients" | "kardex">("products");
  const [search, setSearch] = useState("");
  const [showSearch, setShowSearch] = useState(false);
  const [stockFilter, setStockFilter] = useState<"all" | "low" | "out" | string>("all");
  const [sortBy, setSortBy] = useState<SortKey>("name_asc");
  const [isPending, startTransition] = useTransition();

  // Create Retail Product Modal
  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState("");
  const [newCategoryId, setNewCategoryId] = useState(categories[0]?.id ?? "");
  const [newSalePrice, setNewSalePrice] = useState("");
  const [newUnitCost, setNewUnitCost] = useState("");
  const [newInitialStock, setNewInitialStock] = useState("0");
  const [newMinStock, setNewMinStock] = useState("5");
  const [newSku, setNewSku] = useState("");
  const [newImageUrl, setNewImageUrl] = useState("");

  // Product Detail / Stock Sheet Modal
  const [activeProduct, setActiveProduct] = useState<ProductInventoryItem | null>(null);
  const [productModalTab, setProductModalTab] = useState<"stock" | "edit">("stock");
  const [movementType, setMovementType] = useState<MovementTypeOpt>("purchase_in");
  const [inputQty, setInputQty] = useState("1");
  const [unitCostUsd, setUnitCostUsd] = useState("");
  const [notes, setNotes] = useState("");

  // Edit product fields inside product modal
  const [editName, setEditName] = useState("");
  const [editCategoryId, setEditCategoryId] = useState("");
  const [editSalePrice, setEditSalePrice] = useState("");
  const [editUnitCost, setEditUnitCost] = useState("");
  const [editMinStock, setEditMinStock] = useState("");
  const [editSku, setEditSku] = useState("");
  const [editImageUrl, setEditImageUrl] = useState("");
  const [editAvailable, setEditAvailable] = useState(true);

  // Ingredient Adjustment Modal (secondary ERP mode)
  const [activeIngredient, setActiveIngredient] = useState<IngredientStockItem | null>(null);
  const [ingMoveType, setIngMoveType] = useState<MovementTypeOpt>("purchase_in");
  const [ingQty, setIngQty] = useState("1");
  const [ingUsePurchaseUnit, setIngUsePurchaseUnit] = useState(true);
  const [ingCost, setIngCost] = useState("");
  const [ingNotes, setIngNotes] = useState("");

  const stats = useMemo(() => {
    const productValuation = products.reduce((sum, p) => {
      if (!p.trackInventory) return sum;
      return sum + Math.max(p.quantityOnHand, 0) * p.unitCostUsd;
    }, 0);
    const ingredientValuation = ingredients.reduce(
      (sum, i) => sum + Math.max(i.quantityOnHand, 0) * i.avgUnitCostUsd,
      0
    );
    const totalValuation = productValuation + ingredientValuation;

    const outCount = products.filter(
      (p) => p.trackInventory && p.quantityOnHand <= 0
    ).length;
    const lowCount = products.filter(
      (p) =>
        p.trackInventory &&
        p.quantityOnHand > 0 &&
        p.minStock > 0 &&
        p.quantityOnHand <= p.minStock
    ).length;

    return {
      totalRefs: products.length,
      totalValuation,
      outCount,
      lowCount,
      alertCount: outCount + lowCount,
    };
  }, [products, ingredients]);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = products.filter((p) => {
      if (stockFilter === "low") {
        if (!p.trackInventory) return false;
        const isAlert =
          p.quantityOnHand <= 0 ||
          (p.minStock > 0 && p.quantityOnHand <= p.minStock);
        if (!isAlert) return false;
      } else if (stockFilter === "out") {
        if (!p.trackInventory || p.quantityOnHand > 0) return false;
      } else if (stockFilter !== "all") {
        if (p.categoryId !== stockFilter) return false;
      }

      if (q) {
        return (
          p.name.toLowerCase().includes(q) ||
          (p.sku ?? "").toLowerCase().includes(q) ||
          p.categoryName.toLowerCase().includes(q)
        );
      }
      return true;
    });

    return [...list].sort((a, b) => {
      if (sortBy === "stock_low") {
        const aScore = a.trackInventory ? a.quantityOnHand : 999999;
        const bScore = b.trackInventory ? b.quantityOnHand : 999999;
        return aScore - bScore;
      }
      if (sortBy === "price_desc") {
        return b.salePriceUsd - a.salePriceUsd;
      }
      return a.name.localeCompare(b.name, "es");
    });
  }, [products, stockFilter, search, sortBy]);

  const filteredIngredients = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return ingredients;
    return ingredients.filter(
      (i) =>
        i.name.toLowerCase().includes(q) ||
        (i.sku ?? "").toLowerCase().includes(q) ||
        i.categoryLabel.toLowerCase().includes(q)
    );
  }, [ingredients, search]);

  function cycleSort() {
    setSortBy((prev) => {
      if (prev === "name_asc") return "stock_low";
      if (prev === "stock_low") return "price_desc";
      return "name_asc";
    });
  }

  function openProductModal(p: ProductInventoryItem, initialTab: "stock" | "edit" = "stock") {
    setActiveProduct(p);
    setProductModalTab(p.trackInventory ? initialTab : "edit");
    setMovementType("purchase_in");
    setInputQty("1");
    setUnitCostUsd(p.unitCostUsd > 0 ? String(Number(p.unitCostUsd.toFixed(4))) : "");
    setNotes("");

    setEditName(p.name);
    setEditCategoryId(p.categoryId ?? "");
    setEditSalePrice(String(Number(p.salePriceUsd.toFixed(2))));
    setEditUnitCost(String(Number(p.unitCostUsd.toFixed(4))));
    setEditMinStock(String(Number(p.minStock)));
    setEditSku(p.sku ?? "");
    setEditImageUrl(p.imageUrl ?? "");
    setEditAvailable(p.isAvailable);
  }

  function openIngredientModal(ing: IngredientStockItem) {
    setActiveIngredient(ing);
    setIngMoveType("purchase_in");
    setIngQty("1");
    setIngUsePurchaseUnit(ing.conversionFactor > 1);
    setIngCost(
      ing.conversionFactor > 1
        ? String(Number((ing.avgUnitCostUsd * ing.conversionFactor).toFixed(2)))
        : String(Number(ing.avgUnitCostUsd.toFixed(4)))
    );
    setIngNotes("");
  }

  function openCreateModal() {
    setNewName("");
    setNewCategoryId(categories[0]?.id ?? "");
    setNewSalePrice("");
    setNewUnitCost("");
    setNewInitialStock("0");
    setNewMinStock("5");
    setNewSku("");
    setNewImageUrl("");
    setCreateOpen(true);
  }

  function handleCreateProduct(e: React.FormEvent) {
    e.preventDefault();
    startTransition(async () => {
      const res = await quickCreateRetailProductAction({
        businessId,
        branchId,
        warehouseId,
        name: newName,
        categoryId: newCategoryId || null,
        sku: newSku,
        imageUrl: newImageUrl,
        salePriceUsd: Number(newSalePrice || 0),
        unitCostUsd: Number(newUnitCost || 0),
        initialStock: Number(newInitialStock || 0),
        minStock: Number(newMinStock || 0),
      });
      if (res.error) toast.error(res.error);
      else {
        toast.success("Producto creado y sincronizado en POS e Inventario");
        setCreateOpen(false);
        router.refresh();
      }
    });
  }

  function handleSaveProductMovement(e: React.FormEvent) {
    e.preventDefault();
    if (!activeProduct) return;
    startTransition(async () => {
      const res = await adjustInventoryAction({
        businessId,
        branchId,
        warehouseId,
        itemType: "product",
        itemId: activeProduct.id,
        movementType,
        inputQty: Number(inputQty),
        usePurchaseUnit: false,
        unitCostUsd:
          movementType === "purchase_in" && unitCostUsd !== ""
            ? Number(unitCostUsd)
            : undefined,
        notes,
      });
      if (res.error) toast.error(res.error);
      else {
        toast.success("Stock actualizado y registrado en Kardex");
        setActiveProduct(null);
        router.refresh();
      }
    });
  }

  function handleUpdateProduct(e: React.FormEvent) {
    e.preventDefault();
    if (!activeProduct) return;
    startTransition(async () => {
      const res = await quickUpdateRetailProductAction({
        businessId,
        warehouseId,
        productId: activeProduct.id,
        name: editName,
        categoryId: editCategoryId || null,
        sku: editSku,
        imageUrl: editImageUrl,
        salePriceUsd: Number(editSalePrice || 0),
        unitCostUsd: Number(editUnitCost || 0),
        minStock: Number(editMinStock || 0),
        isAvailable: editAvailable,
        hasRecipeOrCombo: activeProduct.hasRecipe || activeProduct.productType === "combo",
      });
      if (res.error) toast.error(res.error);
      else {
        toast.success("Producto actualizado");
        setActiveProduct(null);
        router.refresh();
      }
    });
  }

  function handleSaveIngredientMovement(e: React.FormEvent) {
    e.preventDefault();
    if (!activeIngredient) return;
    startTransition(async () => {
      const res = await adjustInventoryAction({
        businessId,
        branchId,
        warehouseId,
        itemType: "ingredient",
        itemId: activeIngredient.itemId,
        movementType: ingMoveType,
        inputQty: Number(ingQty),
        usePurchaseUnit:
          ingMoveType !== "physical_count" &&
          activeIngredient.conversionFactor > 1 &&
          ingUsePurchaseUnit,
        unitCostUsd:
          ingMoveType === "purchase_in" && ingCost !== "" ? Number(ingCost) : undefined,
        notes: ingNotes,
      });
      if (res.error) toast.error(res.error);
      else {
        toast.success("Insumo actualizado en Kardex");
        setActiveIngredient(null);
        router.refresh();
      }
    });
  }

  const createMarginPct = useMemo(() => {
    const p = Number(newSalePrice || 0);
    const c = Number(newUnitCost || 0);
    if (p <= 0) return null;
    return ((p - c) / p) * 100;
  }, [newSalePrice, newUnitCost]);

  const sortLabel =
    sortBy === "name_asc"
      ? "A–Z"
      : sortBy === "stock_low"
      ? "Menor stock"
      : "Mayor precio";

  const previewIngConverted =
    activeIngredient &&
    ingMoveType !== "physical_count" &&
    activeIngredient.conversionFactor > 1 &&
    ingUsePurchaseUnit
      ? Number(ingQty || 0) * activeIngredient.conversionFactor
      : Number(ingQty || 0);

  return (
    <div className="max-w-5xl mx-auto space-y-4 pb-24 xl:pb-6">
      {/* Top Header */}
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight">Inventario</h1>
          <p className="text-xs text-[var(--muted-foreground)] truncate">
            {warehouseName} · Stock en tiempo real sincronizado con POS
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setShowSearch((s) => !s)}
            className={`h-10 w-10 rounded-full border flex items-center justify-center shadow-soft cursor-pointer transition-colors ${
              showSearch || search
                ? "border-[var(--brand)] bg-[var(--brand-soft)] text-[var(--brand)]"
                : "border-[var(--border)] bg-[var(--card)] text-[var(--muted-foreground)]"
            }`}
            aria-label="Buscar producto"
          >
            {showSearch ? <X className="h-4 w-4" /> : <Search className="h-4 w-4" />}
          </button>

          <Link
            href="/products"
            className="h-10 w-10 sm:w-auto sm:px-3.5 rounded-full border border-[var(--border)] bg-[var(--card)] flex items-center justify-center gap-1.5 text-xs font-semibold text-[var(--foreground)] shadow-soft hover:border-[var(--brand)]/50 transition-colors"
            title="Catálogo avanzado, combos y kits"
          >
            <SlidersHorizontal className="h-4 w-4 text-[var(--brand)]" />
            <span className="hidden sm:inline">Combos y Catálogo</span>
          </Link>

          <Button
            onClick={openCreateModal}
            className="hidden xl:inline-flex rounded-full bg-[#1C1B1A] hover:bg-[#2F2D2B] dark:bg-[var(--brand)] text-white"
          >
            <PlusCircle className="h-4 w-4" />
            Crear producto
          </Button>
        </div>
      </div>

      {/* Expandable Search Input */}
      {showSearch && (
        <div className="relative">
          <Search className="h-4 w-4 text-[var(--muted-foreground)] absolute left-4 top-3.5" />
          <Input
            autoFocus
            placeholder="Buscar producto, SKU o categoría..."
            className="pl-11 pr-10 rounded-full shadow-soft"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch("")}
              className="absolute right-3.5 top-3 text-[var(--muted-foreground)] hover:text-[var(--foreground)] cursor-pointer"
              aria-label="Limpiar búsqueda"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      )}

      {/* Top 2-Card KPI Strip (Exact Screenshot #2 hierarchy) */}
      <div className="grid grid-cols-2 gap-3">
        <Card className="rounded-2xl sm:rounded-3xl shadow-soft">
          <CardContent className="p-4 space-y-1">
            <p className="text-xs font-semibold text-[var(--foreground)]">
              Total de referencias
            </p>
            <p className="text-2xl sm:text-3xl font-extrabold tabular-nums tracking-tight text-[var(--foreground)]">
              {stats.totalRefs}
            </p>
            <p className="text-[11px] text-[var(--muted-foreground)] truncate">
              {stats.outCount > 0 || stats.lowCount > 0 ? (
                <span>
                  <span className="text-red-600 dark:text-red-400 font-semibold">
                    {stats.outCount} sin stock
                  </span>
                  {stats.lowCount > 0 && (
                    <>
                      {" · "}
                      <span className="text-amber-600 dark:text-amber-400 font-semibold">
                        {stats.lowCount} bajos
                      </span>
                    </>
                  )}
                </span>
              ) : (
                "Todo disponible"
              )}
            </p>
          </CardContent>
        </Card>

        <Card className="rounded-2xl sm:rounded-3xl shadow-soft">
          <CardContent className="p-4 space-y-1">
            <p className="text-xs font-semibold text-[var(--foreground)]">
              Costo total
            </p>
            <p className="text-2xl sm:text-3xl font-extrabold tabular-nums tracking-tight text-[var(--foreground)] truncate">
              {formatUSD(stats.totalValuation)}
            </p>
            <p className="text-[11px] text-[var(--muted-foreground)] tabular-nums truncate">
              {formatVES(usdToVes(stats.totalValuation, exchangeRate))}
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Mode Switch (Productos | Insumos | Kardex) */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="inline-flex rounded-full border border-[var(--border)] bg-[var(--card)] p-1 shadow-soft">
          <button
            type="button"
            onClick={() => setSection("products")}
            className={`rounded-full px-3.5 py-1.5 text-xs font-bold cursor-pointer transition-colors ${
              section === "products"
                ? "bg-[var(--brand)] text-white"
                : "text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
            }`}
          >
            Productos ({products.length})
          </button>
          {ingredients.length > 0 && (
            <button
              type="button"
              onClick={() => setSection("ingredients")}
              className={`rounded-full px-3.5 py-1.5 text-xs font-bold cursor-pointer transition-colors ${
                section === "ingredients"
                  ? "bg-[var(--brand)] text-white"
                  : "text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
              }`}
            >
              Insumos ({ingredients.length})
            </button>
          )}
          <button
            type="button"
            onClick={() => setSection("kardex")}
            className={`rounded-full px-3.5 py-1.5 text-xs font-bold cursor-pointer transition-colors ${
              section === "kardex"
                ? "bg-[var(--brand)] text-white"
                : "text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
            }`}
          >
            Kardex ({movements.length})
          </button>
        </div>

        {section === "products" && (
          <span className="text-[11px] font-medium text-[var(--muted-foreground)]">
            Orden: <strong className="text-[var(--foreground)]">{sortLabel}</strong>
          </span>
        )}
      </div>

      {/* Filter Bar (Exact Screenshot #2 style: Sort + Todas + Unidades bajas + Sin stock + Categories) */}
      {section === "products" && (
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
          <button
            type="button"
            onClick={cycleSort}
            title={`Cambiar orden (actual: ${sortLabel})`}
            className="h-9 px-3 rounded-xl bg-[#1C1B1A] dark:bg-[var(--brand)] text-white flex items-center gap-1.5 shrink-0 text-xs font-bold shadow-soft cursor-pointer"
          >
            <ArrowDownUp className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={() => setStockFilter("all")}
            className={`h-9 px-4 rounded-xl text-xs font-bold shrink-0 transition-colors cursor-pointer ${
              stockFilter === "all"
                ? "bg-[var(--brand)] text-white shadow-soft"
                : "bg-[var(--card)] border border-[var(--border)] text-[var(--foreground)]"
            }`}
          >
            Todas
          </button>

          <button
            type="button"
            onClick={() => setStockFilter("low")}
            className={`h-9 px-3.5 rounded-xl text-xs font-bold shrink-0 inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
              stockFilter === "low"
                ? "bg-[var(--brand)] text-white shadow-soft"
                : "bg-[var(--card)] border border-[var(--border)] text-[var(--foreground)]"
            }`}
          >
            <AlertCircle className="h-3.5 w-3.5" />
            Unidades bajas
            {stats.alertCount > 0 && (
              <span
                className={`px-1.5 py-0.5 rounded-full text-[10px] font-extrabold ${
                  stockFilter === "low"
                    ? "bg-white/20 text-white"
                    : "bg-red-500/12 text-red-600 dark:text-red-400"
                }`}
              >
                {stats.alertCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setStockFilter("out")}
            className={`h-9 px-3.5 rounded-xl text-xs font-bold shrink-0 inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
              stockFilter === "out"
                ? "bg-[var(--brand)] text-white shadow-soft"
                : "bg-[var(--card)] border border-[var(--border)] text-[var(--foreground)]"
            }`}
          >
            Sin stock
            {stats.outCount > 0 && (
              <span
                className={`px-1.5 py-0.5 rounded-full text-[10px] font-extrabold ${
                  stockFilter === "out"
                    ? "bg-white/20 text-white"
                    : "bg-red-500/12 text-red-600 dark:text-red-400"
                }`}
              >
                {stats.outCount}
              </span>
            )}
          </button>

          {categories.map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => setStockFilter(cat.id)}
              className={`h-9 px-3.5 rounded-xl text-xs font-bold shrink-0 transition-colors cursor-pointer ${
                stockFilter === cat.id
                  ? "bg-[var(--brand)] text-white shadow-soft"
                  : "bg-[var(--card)] border border-[var(--border)] text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
              }`}
            >
              {cat.name}
            </button>
          ))}
        </div>
      )}

      {/* SECTION 1: UNIFIED RETAIL PRODUCT PHOTO CARDS */}
      {section === "products" && (
        filteredProducts.length === 0 ? (
          <EmptyState
            icon={Boxes}
            title={
              products.length === 0
                ? "Aún no tienes productos en inventario"
                : "Sin productos con este filtro"
            }
            description={
              products.length === 0
                ? "Pulsa 'Crear producto' para agregar tus referencias retail con precio, costo y stock."
                : "Prueba limpiando la búsqueda o cambiando el filtro activo."
            }
            action={
              products.length === 0 ? (
                <Button onClick={openCreateModal} className="rounded-full">
                  <PlusCircle className="h-4 w-4" />
                  Crear primer producto
                </Button>
              ) : (
                <Button
                  variant="outline"
                  onClick={() => {
                    setStockFilter("all");
                    setSearch("");
                  }}
                >
                  Ver todas las referencias
                </Button>
              )
            }
          />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {filteredProducts.map((p) => {
              const isOut = p.trackInventory && p.quantityOnHand <= 0;
              const isLow =
                p.trackInventory &&
                p.quantityOnHand > 0 &&
                p.minStock > 0 &&
                p.quantityOnHand <= p.minStock;
              const hasAlert = isOut || isLow;

              return (
                <div
                  key={p.id}
                  onClick={() => openProductModal(p, "stock")}
                  className="rounded-2xl border border-[var(--border)] bg-[var(--card)] p-3 shadow-soft hover:border-[var(--brand)]/50 active:scale-[0.99] transition-all cursor-pointer flex items-center gap-3.5"
                >
                  {/* Left Square Photo Thumbnail (Exact Screenshot #2) */}
                  <div className="h-[76px] w-[76px] rounded-xl overflow-hidden shrink-0 border border-[var(--border)]/70 bg-[var(--brand-soft)] flex items-center justify-center relative">
                    {p.imageUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={p.imageUrl}
                        alt={p.name}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <div
                        className="h-full w-full flex flex-col items-center justify-center"
                        style={{
                          backgroundColor: `${p.categoryColor}1A`,
                          color: p.categoryColor,
                        }}
                      >
                        <span className="text-base font-extrabold tracking-tight">
                          {getInitials(p.name)}
                        </span>
                        <Package className="h-3.5 w-3.5 opacity-60 mt-0.5" />
                      </div>
                    )}
                  </div>

                  {/* Right Details Column */}
                  <div className="flex-1 min-w-0 space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <p className="font-bold text-sm sm:text-[15px] leading-snug text-[var(--foreground)] line-clamp-1">
                        {p.name}
                      </p>
                      {hasAlert && (
                        <span
                          className={`h-6 w-6 rounded-full flex items-center justify-center shrink-0 ${
                            isOut
                              ? "bg-red-500/12 text-red-600 dark:text-red-400"
                              : "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                          }`}
                          title={isOut ? "Sin stock" : "Unidades bajas"}
                        >
                          <AlertCircle className="h-3.5 w-3.5" />
                        </span>
                      )}
                    </div>

                    {/* Availability Pill */}
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {!p.trackInventory ? (
                        <span className="inline-flex items-center rounded-lg bg-[var(--brand-soft)] text-[var(--brand-ink)] px-2.5 py-0.5 text-xs font-bold">
                          {p.productType === "combo" ? "Combo / Kit" : "A pedido"}
                        </span>
                      ) : isOut ? (
                        <span className="inline-flex items-center rounded-lg bg-red-500/12 text-red-600 dark:text-red-400 px-2.5 py-0.5 text-xs font-bold">
                          No disponible
                        </span>
                      ) : isLow ? (
                        <span className="inline-flex items-center rounded-lg bg-amber-500/15 text-amber-800 dark:text-amber-300 px-2.5 py-0.5 text-xs font-bold tabular-nums">
                          {formatStockNumber(p.quantityOnHand)} disponibles · Bajo
                        </span>
                      ) : (
                        <span className="inline-flex items-center rounded-lg bg-emerald-500/12 text-emerald-700 dark:text-emerald-400 px-2.5 py-0.5 text-xs font-bold tabular-nums">
                          {formatStockNumber(p.quantityOnHand)} disponibles
                        </span>
                      )}

                      {!p.isAvailable && (
                        <span className="inline-flex items-center rounded-lg bg-[var(--muted)] text-[var(--muted-foreground)] px-2 py-0.5 text-[10px] font-semibold">
                          Oculto en POS
                        </span>
                      )}
                    </div>

                    {/* Price + Bs + Cost */}
                    <div className="flex items-baseline justify-between gap-2 pt-0.5 tabular-nums">
                      <div className="flex items-baseline gap-1.5 min-w-0">
                        <span className="text-base font-extrabold text-[var(--foreground)]">
                          {formatUSD(p.salePriceUsd)}
                        </span>
                        <span className="text-[11px] text-[var(--muted-foreground)] truncate">
                          {formatVES(usdToVes(p.salePriceUsd, exchangeRate))}
                        </span>
                      </div>
                      {p.unitCostUsd > 0 && (
                        <span className="text-[11px] text-[var(--muted-foreground)] shrink-0">
                          Costo {formatUSD(p.unitCostUsd)}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )
      )}

      {/* SECTION 2: INGREDIENTS / RAW MATERIALS (for businesses using Kits/Recipes) */}
      {section === "ingredients" && (
        filteredIngredients.length === 0 ? (
          <EmptyState
            icon={Layers}
            title="Sin insumos registrados"
            description="Si armas kits o combos con insumos por peso/paquete, gestiónalos en Kits y Costos."
          />
        ) : (
          <Card className="rounded-3xl overflow-hidden divide-y divide-[var(--border)]">
            {filteredIngredients.map((i) => {
              const isOut = i.quantityOnHand <= 0;
              const isLow = i.minStock > 0 && i.quantityOnHand <= i.minStock;
              const valuation = Math.max(i.quantityOnHand, 0) * i.avgUnitCostUsd;

              return (
                <div
                  key={i.itemId}
                  onClick={() => openIngredientModal(i)}
                  className="p-4 sm:px-5 hover:bg-[var(--brand-soft)]/35 transition-colors flex items-center justify-between gap-3 cursor-pointer"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <p className="font-bold text-sm truncate">{i.name}</p>
                      <Badge
                        variant={isOut ? "destructive" : isLow ? "warning" : "success"}
                      >
                        {isOut ? "Agotado" : isLow ? "Bajo" : "Óptimo"}
                      </Badge>
                    </div>
                    <p className="text-xs text-[var(--muted-foreground)] tabular-nums">
                      Stock: <strong className="text-[var(--foreground)]">{formatQty(i.quantityOnHand, i.consumptionUnitAbbr)}</strong>
                      {" · "}Mín: {formatQty(i.minStock, i.consumptionUnitAbbr)}
                      {" · "}Valor: <strong className="text-[var(--brand)]">{formatUSD(valuation)}</strong>
                    </p>
                  </div>
                  <Button size="sm" variant="soft" type="button">
                    Ajustar
                  </Button>
                </div>
              );
            })}
          </Card>
        )
      )}

      {/* SECTION 3: KARDEX (IMMUTABLE HISTORY) */}
      {section === "kardex" && (
        movements.length === 0 ? (
          <EmptyState
            icon={History}
            title="Sin movimientos en Kardex"
            description="Cada venta POS, entrada de mercancía o conteo físico quedará auditado aquí."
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
                  ? m.ingredient?.name ?? "Insumo"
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
        )
      )}

      {/* Floating Pill CTA on Mobile & iPad (Exact Screenshot #2) */}
      <div className="xl:hidden fixed bottom-[84px] right-4 z-20 pb-[env(safe-area-inset-bottom)]">
        <Button
          size="lg"
          type="button"
          onClick={openCreateModal}
          className="rounded-full bg-[#1C1B1A] hover:bg-[#2F2D2B] dark:bg-[var(--brand)] text-white shadow-float h-12 px-5 font-bold"
        >
          <PlusCircle className="h-4 w-4" />
          Crear producto
        </Button>
      </div>

      {/* MODAL 1: QUICK CREATE RETAIL PRODUCT */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-w-md max-h-[92vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Nuevo producto retail</DialogTitle>
            <DialogDescription>
              Agrégale precio, costo y stock inicial. Quedará listo para vender en el POS.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleCreateProduct} className="space-y-3.5">
            <div className="space-y-1.5">
              <Label>Nombre del producto *</Label>
              <Input
                required
                placeholder="Ej. Aceite Coposa 1L"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>Precio venta ($) *</Label>
                <Input
                  type="number"
                  step="0.01"
                  min="0"
                  required
                  className="tabular-nums font-bold"
                  placeholder="3.60"
                  value={newSalePrice}
                  onChange={(e) => setNewSalePrice(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Costo compra ($)</Label>
                <Input
                  type="number"
                  step="0.01"
                  min="0"
                  className="tabular-nums"
                  placeholder="2.40"
                  value={newUnitCost}
                  onChange={(e) => setNewUnitCost(e.target.value)}
                />
              </div>
            </div>

            {createMarginPct !== null && (
              <div className="rounded-2xl bg-[var(--brand-soft)] px-3.5 py-2 flex items-center justify-between text-xs tabular-nums">
                <span className="text-[var(--muted-foreground)]">
                  Equiv. {formatVES(usdToVes(Number(newSalePrice || 0), exchangeRate))}
                </span>
                <span className="font-bold text-[var(--brand-ink)]">
                  Margen: {createMarginPct.toFixed(1)}%
                </span>
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>Stock inicial (un)</Label>
                <Input
                  type="number"
                  step="1"
                  min="0"
                  className="tabular-nums font-semibold"
                  value={newInitialStock}
                  onChange={(e) => setNewInitialStock(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Alerta stock mínimo</Label>
                <Input
                  type="number"
                  step="1"
                  min="0"
                  className="tabular-nums"
                  value={newMinStock}
                  onChange={(e) => setNewMinStock(e.target.value)}
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>Categoría</Label>
                <SelectNative
                  value={newCategoryId}
                  onChange={(e) => setNewCategoryId(e.target.value)}
                >
                  <option value="">General</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </SelectNative>
              </div>
              <div className="space-y-1.5">
                <Label>SKU / Código</Label>
                <Input
                  placeholder="Opcional"
                  value={newSku}
                  onChange={(e) => setNewSku(e.target.value)}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label>URL de imagen (opcional)</Label>
              <Input
                type="url"
                placeholder="https://..."
                value={newImageUrl}
                onChange={(e) => setNewImageUrl(e.target.value)}
              />
            </div>

            <div className="pt-1 flex items-center justify-between gap-2 text-xs">
              <Link
                href="/products"
                className="text-[var(--brand)] font-semibold hover:underline"
              >
                ¿Es un combo o kit? Ir a Combos →
              </Link>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setCreateOpen(false)}
                >
                  Cancelar
                </Button>
                <Button type="submit" disabled={isPending}>
                  {isPending ? "Guardando..." : "Crear"}
                </Button>
              </div>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* MODAL 2: PRODUCT STOCK ADJUSTMENT & QUICK EDIT */}
      <Dialog
        open={Boolean(activeProduct)}
        onOpenChange={(open) => {
          if (!open) setActiveProduct(null);
        }}
      >
        <DialogContent className="max-w-md max-h-[92vh] overflow-y-auto">
          {activeProduct && (
            <>
              <DialogHeader>
                <div className="flex items-center gap-3">
                  <div className="h-12 w-12 rounded-xl overflow-hidden shrink-0 border border-[var(--border)] bg-[var(--brand-soft)] flex items-center justify-center">
                    {activeProduct.imageUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={activeProduct.imageUrl}
                        alt={activeProduct.name}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <span className="text-xs font-extrabold text-[var(--brand)]">
                        {getInitials(activeProduct.name)}
                      </span>
                    )}
                  </div>
                  <div className="min-w-0 text-left">
                    <DialogTitle className="truncate">{activeProduct.name}</DialogTitle>
                    <DialogDescription className="tabular-nums">
                      Precio: {formatUSD(activeProduct.salePriceUsd)}
                      {activeProduct.trackInventory
                        ? ` · Stock actual: ${formatStockNumber(activeProduct.quantityOnHand)} un`
                        : " · Descuento por componentes"}
                    </DialogDescription>
                  </div>
                </div>
              </DialogHeader>

              {/* Inner Modal Switch */}
              <div className="grid grid-cols-2 rounded-full bg-[var(--muted)] p-1">
                <button
                  type="button"
                  onClick={() => setProductModalTab("stock")}
                  className={`rounded-full py-1.5 text-xs font-bold cursor-pointer transition-colors ${
                    productModalTab === "stock"
                      ? "bg-[var(--card)] text-[var(--foreground)] shadow-soft"
                      : "text-[var(--muted-foreground)]"
                  }`}
                >
                  Ajustar stock
                </button>
                <button
                  type="button"
                  onClick={() => setProductModalTab("edit")}
                  className={`rounded-full py-1.5 text-xs font-bold cursor-pointer transition-colors inline-flex items-center justify-center gap-1 ${
                    productModalTab === "edit"
                      ? "bg-[var(--card)] text-[var(--foreground)] shadow-soft"
                      : "text-[var(--muted-foreground)]"
                  }`}
                >
                  <Pencil className="h-3 w-3" />
                  Editar producto
                </button>
              </div>

              {productModalTab === "stock" ? (
                !activeProduct.trackInventory ? (
                  <div className="rounded-2xl border border-[var(--border)] bg-[var(--brand-soft)] p-4 space-y-3 text-sm">
                    <p className="font-semibold text-[var(--brand-ink)]">
                      Este producto es un {activeProduct.productType === "combo" ? "Combo / Kit" : "producto con receta"}.
                    </p>
                    <p className="text-xs text-[var(--muted-foreground)]">
                      Su inventario se descuenta automáticamente de cada componente cuando registras una venta en el POS.
                    </p>
                    <Button variant="outline" size="sm" asChild>
                      <Link href="/products">Editar composición en Combos →</Link>
                    </Button>
                  </div>
                ) : (
                  <form onSubmit={handleSaveProductMovement} className="space-y-4">
                    <div className="space-y-1.5">
                      <Label>Tipo de movimiento</Label>
                      <SelectNative
                        value={movementType}
                        onChange={(e) =>
                          setMovementType(e.target.value as MovementTypeOpt)
                        }
                      >
                        <option value="purchase_in">Entrada por compra (+)</option>
                        <option value="manual_in">Entrada manual (+)</option>
                        <option value="manual_out">Salida manual (-)</option>
                        <option value="waste">Merma / Desperdicio (-)</option>
                        <option value="damaged">Producto dañado (-)</option>
                        <option value="expired">Producto vencido (-)</option>
                        <option value="physical_count">Conteo físico exacto (=)</option>
                      </SelectNative>
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div className="space-y-1.5">
                        <Label>
                          {movementType === "physical_count"
                            ? "Stock real contado"
                            : "Cantidad (un)"}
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
                          <Label>Costo unit. ($)</Label>
                          <Input
                            type="number"
                            step="0.01"
                            min="0"
                            className="tabular-nums"
                            placeholder="Opcional"
                            value={unitCostUsd}
                            onChange={(e) => setUnitCostUsd(e.target.value)}
                          />
                        </div>
                      )}
                    </div>

                    {movementType !== "physical_count" && (
                      <div className="rounded-2xl bg-[var(--brand-soft)] px-3.5 py-2.5 text-xs tabular-nums flex items-center justify-between">
                        <span>Nuevo saldo estimado:</span>
                        <strong className="text-[var(--brand-ink)]">
                          {formatStockNumber(
                            activeProduct.quantityOnHand +
                              (["purchase_in", "manual_in"].includes(movementType)
                                ? Number(inputQty || 0)
                                : -Number(inputQty || 0))
                          )}{" "}
                          un
                        </strong>
                      </div>
                    )}

                    <div className="space-y-1.5">
                      <Label>Nota / Factura</Label>
                      <Input
                        placeholder="Ej. Reposición proveedor"
                        value={notes}
                        onChange={(e) => setNotes(e.target.value)}
                      />
                    </div>

                    <div className="flex justify-end gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => setActiveProduct(null)}
                      >
                        Cancelar
                      </Button>
                      <Button type="submit" disabled={isPending}>
                        {isPending ? "Aplicando..." : "Confirmar ajuste"}
                      </Button>
                    </div>
                  </form>
                )
              ) : (
                <form onSubmit={handleUpdateProduct} className="space-y-3.5">
                  <div className="space-y-1.5">
                    <Label>Nombre *</Label>
                    <Input
                      required
                      value={editName}
                      onChange={(e) => setEditName(e.target.value)}
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <Label>Precio venta ($)</Label>
                      <Input
                        type="number"
                        step="0.01"
                        min="0"
                        required
                        className="tabular-nums font-bold"
                        value={editSalePrice}
                        onChange={(e) => setEditSalePrice(e.target.value)}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label>Costo ($)</Label>
                      <Input
                        type="number"
                        step="0.01"
                        min="0"
                        disabled={
                          activeProduct.hasRecipe ||
                          activeProduct.productType === "combo"
                        }
                        className="tabular-nums"
                        value={editUnitCost}
                        onChange={(e) => setEditUnitCost(e.target.value)}
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <Label>Categoría</Label>
                      <SelectNative
                        value={editCategoryId}
                        onChange={(e) => setEditCategoryId(e.target.value)}
                      >
                        <option value="">General</option>
                        {categories.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                      </SelectNative>
                    </div>
                    <div className="space-y-1.5">
                      <Label>Stock mínimo</Label>
                      <Input
                        type="number"
                        step="1"
                        min="0"
                        className="tabular-nums"
                        value={editMinStock}
                        onChange={(e) => setEditMinStock(e.target.value)}
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <Label>SKU</Label>
                      <Input
                        value={editSku}
                        onChange={(e) => setEditSku(e.target.value)}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label>Foto URL</Label>
                      <Input
                        type="url"
                        placeholder="https://..."
                        value={editImageUrl}
                        onChange={(e) => setEditImageUrl(e.target.value)}
                      />
                    </div>
                  </div>

                  <label className="flex items-center gap-2 text-xs font-medium cursor-pointer pt-1">
                    <input
                      type="checkbox"
                      checked={editAvailable}
                      onChange={(e) => setEditAvailable(e.target.checked)}
                      className="h-4 w-4 accent-[var(--brand)]"
                    />
                    Visible y disponible para vender en el POS
                  </label>

                  <div className="flex justify-end gap-2 pt-1">
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => setActiveProduct(null)}
                    >
                      Cancelar
                    </Button>
                    <Button type="submit" disabled={isPending}>
                      {isPending ? "Guardando..." : "Guardar cambios"}
                    </Button>
                  </div>
                </form>
              )}
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* MODAL 3: INGREDIENT MOVEMENT */}
      <Dialog
        open={Boolean(activeIngredient)}
        onOpenChange={(open) => {
          if (!open) setActiveIngredient(null);
        }}
      >
        <DialogContent className="max-w-md">
          {activeIngredient && (
            <>
              <DialogHeader>
                <DialogTitle>{activeIngredient.name}</DialogTitle>
                <DialogDescription>
                  Stock actual:{" "}
                  {formatQty(
                    activeIngredient.quantityOnHand,
                    activeIngredient.consumptionUnitAbbr
                  )}
                </DialogDescription>
              </DialogHeader>

              <form onSubmit={handleSaveIngredientMovement} className="space-y-4">
                <div className="space-y-1.5">
                  <Label>Tipo de movimiento</Label>
                  <SelectNative
                    value={ingMoveType}
                    onChange={(e) => setIngMoveType(e.target.value as MovementTypeOpt)}
                  >
                    <option value="purchase_in">Entrada por compra (+)</option>
                    <option value="manual_in">Entrada manual (+)</option>
                    <option value="manual_out">Salida manual (-)</option>
                    <option value="waste">Merma (-)</option>
                    <option value="physical_count">Conteo físico (=)</option>
                  </SelectNative>
                </div>

                {activeIngredient.conversionFactor > 1 &&
                  ingMoveType !== "physical_count" && (
                    <label className="flex items-center gap-2 rounded-2xl border border-[var(--border)] bg-[var(--brand-soft)] p-3 text-xs cursor-pointer">
                      <input
                        type="checkbox"
                        checked={ingUsePurchaseUnit}
                        onChange={(e) => setIngUsePurchaseUnit(e.target.checked)}
                        className="h-4 w-4 accent-[var(--brand)]"
                      />
                      <span>
                        Ingresar en <strong>{activeIngredient.purchaseUnitAbbr}</strong> (×
                        {activeIngredient.conversionFactor}{" "}
                        {activeIngredient.consumptionUnitAbbr})
                      </span>
                    </label>
                  )}

                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label>Cantidad</Label>
                    <Input
                      type="number"
                      step="0.01"
                      min="0"
                      required
                      className="tabular-nums font-bold"
                      value={ingQty}
                      onChange={(e) => setIngQty(e.target.value)}
                    />
                  </div>
                  {ingMoveType === "purchase_in" && (
                    <div className="space-y-1.5">
                      <Label>Costo ($)</Label>
                      <Input
                        type="number"
                        step="0.0001"
                        min="0"
                        className="tabular-nums"
                        value={ingCost}
                        onChange={(e) => setIngCost(e.target.value)}
                      />
                    </div>
                  )}
                </div>

                {ingMoveType !== "physical_count" && (
                  <div className="rounded-2xl bg-[var(--brand-soft)] px-3 py-2 text-xs tabular-nums">
                    Impacto:{" "}
                    <strong>
                      {["purchase_in", "manual_in"].includes(ingMoveType) ? "+" : "-"}
                      {formatQty(
                        previewIngConverted,
                        activeIngredient.consumptionUnitAbbr
                      )}
                    </strong>
                  </div>
                )}

                <div className="space-y-1.5">
                  <Label>Nota</Label>
                  <Input
                    value={ingNotes}
                    onChange={(e) => setIngNotes(e.target.value)}
                    placeholder="Opcional"
                  />
                </div>

                <div className="flex justify-end gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setActiveIngredient(null)}
                  >
                    Cancelar
                  </Button>
                  <Button type="submit" disabled={isPending}>
                    {isPending ? "Aplicando..." : "Confirmar"}
                  </Button>
                </div>
              </form>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
