import type { AppContext } from "@/lib/context";
import { round2 } from "@/lib/format";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { computeComboAvailable } from "./combo-math";

export type ComboComponent = {
  productId: string;
  name: string;
  imageUrl: string | null;
  quantity: number;
  unitCost: number;
  /** Stock actual del componente; null si el componente descuenta por receta. */
  stock: number | null;
};

export type InvProduct = {
  id: string;
  name: string;
  sku: string | null;
  imageUrl: string | null;
  categoryId: string | null;
  categoryName: string | null;
  productType: "simple" | "combo" | "variant";
  hasRecipe: boolean;
  price: number;
  cost: number;
  minStock: number;
  /**
   * Stock físico para productos individuales; para combos es la cantidad armable
   * según el stock disponible de sus componentes; null cuando descuenta por receta.
   */
  stock: number | null;
  comboItems: ComboComponent[];
  /** Combos activos que incluyen este producto como componente. */
  usedInCombos: Array<{ id: string; name: string }>;
};

export type InventoryData = {
  products: InvProduct[];
  categories: Array<{ id: string; name: string }>;
};

type ProductRow = {
  id: string;
  name: string;
  sku: string | null;
  image_url: string | null;
  category_id: string | null;
  product_type: "simple" | "combo" | "variant";
  sale_price_usd: number;
  manual_cost_usd: number;
  calculated_cost_usd: number;
  min_stock: number;
  has_recipe: boolean;
  track_inventory: boolean;
  categories: { name: string } | null;
};

type ComboItemRow = {
  combo_product_id: string;
  component_product_id: string | null;
  quantity: number;
};

export async function getInventoryData(ctx: AppContext): Promise<InventoryData> {
  const supabase = await createServerSupabaseClient();

  const [productsRes, categoriesRes, stockRes, comboItemsRes] = await Promise.all([
    supabase
      .from("products")
      .select(
        "id, name, sku, image_url, category_id, product_type, sale_price_usd, manual_cost_usd, calculated_cost_usd, min_stock, has_recipe, track_inventory, categories(name)"
      )
      .eq("business_id", ctx.businessId)
      .eq("is_active", true)
      .neq("product_type", "addon")
      .order("name"),
    supabase.from("categories").select("id, name").eq("business_id", ctx.businessId).eq("is_active", true).order("name"),
    ctx.warehouseId
      ? supabase
          .from("inventories")
          .select("product_id, quantity_on_hand")
          .eq("warehouse_id", ctx.warehouseId)
          .eq("item_type", "product")
      : Promise.resolve({ data: [] as Array<{ product_id: string; quantity_on_hand: number }> }),
    supabase
      .from("combo_items")
      .select("combo_product_id, component_product_id, quantity")
      .eq("business_id", ctx.businessId)
      .eq("item_type", "product"),
  ]);

  const rawProducts = (productsRes.data ?? []) as unknown as ProductRow[];
  const stockById = new Map<string, number>(
    (stockRes.data ?? []).map((r) => [r.product_id as string, Number(r.quantity_on_hand)])
  );
  const productById = new Map(rawProducts.map((p) => [p.id, p]));

  const comboItemsByCombo = new Map<string, ComboComponent[]>();
  const usedInCombosByComponent = new Map<string, Array<{ id: string; name: string }>>();

  for (const row of (comboItemsRes.data ?? []) as ComboItemRow[]) {
    if (!row.component_product_id) continue;
    const combo = productById.get(row.combo_product_id);
    const comp = productById.get(row.component_product_id);
    if (!combo || combo.product_type !== "combo" || !comp) continue;

    const compStock = comp.has_recipe ? null : (stockById.get(comp.id) ?? 0);
    const compCost = Number(comp.calculated_cost_usd) || Number(comp.manual_cost_usd) || 0;

    const list = comboItemsByCombo.get(combo.id) ?? [];
    list.push({
      productId: comp.id,
      name: comp.name,
      imageUrl: comp.image_url,
      quantity: Number(row.quantity),
      unitCost: compCost,
      stock: compStock,
    });
    comboItemsByCombo.set(combo.id, list);

    const parents = usedInCombosByComponent.get(comp.id) ?? [];
    if (!parents.some((p) => p.id === combo.id)) {
      parents.push({ id: combo.id, name: combo.name });
      usedInCombosByComponent.set(comp.id, parents);
    }
  }

  return {
    products: rawProducts.map((p) => {
      const isCombo = p.product_type === "combo";
      const comboItems = isCombo ? (comboItemsByCombo.get(p.id) ?? []) : [];
      const computedComboCost =
        isCombo && comboItems.length > 0
          ? round2(comboItems.reduce((sum, item) => sum + item.unitCost * item.quantity, 0))
          : null;
      const baseCost = Number(p.calculated_cost_usd) || Number(p.manual_cost_usd) || 0;
      const stock = isCombo
        ? computeComboAvailable(comboItems)
        : p.has_recipe
          ? null
          : (stockById.get(p.id) ?? 0);

      return {
        id: p.id,
        name: p.name,
        sku: p.sku,
        imageUrl: p.image_url,
        categoryId: p.category_id,
        categoryName: p.categories?.name ?? null,
        productType: p.product_type,
        hasRecipe: p.has_recipe,
        price: Number(p.sale_price_usd),
        cost: computedComboCost ?? baseCost,
        minStock: Number(p.min_stock),
        stock,
        comboItems,
        usedInCombos: usedInCombosByComponent.get(p.id) ?? [],
      };
    }),
    categories: categoriesRes.data ?? [],
  };
}
