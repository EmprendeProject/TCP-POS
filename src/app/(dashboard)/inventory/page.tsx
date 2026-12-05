import { getAppContext } from "@/lib/auth/context";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import {
  InventoryView,
  type CategoryOption,
  type IngredientStockItem,
  type MovementRow,
  type ProductInventoryItem,
} from "@/modules/inventory/inventory-view";

export const dynamic = "force-dynamic";

export default async function InventoryPage() {
  const ctx = await getAppContext();
  const supabase = await createServerSupabaseClient();

  const [prodRes, catRes, ingRes, invRes, movRes] = await Promise.all([
    supabase
      .from("products")
      .select(
        "id, sku, barcode, name, image_url, category_id, product_type, sale_price_usd, calculated_cost_usd, manual_cost_usd, track_inventory, has_recipe, min_stock, is_available"
      )
      .eq("business_id", ctx.business.id)
      .eq("is_active", true)
      .neq("product_type", "addon")
      .order("name", { ascending: true }),
    supabase
      .from("categories")
      .select("id, name, color")
      .eq("business_id", ctx.business.id)
      .eq("is_active", true)
      .order("sort_order", { ascending: true })
      .order("name", { ascending: true }),
    supabase
      .from("ingredients")
      .select(
        "id, sku, name, category_label, min_stock, current_unit_cost_usd, conversion_factor, purchase_unit:units_of_measure!ingredients_purchase_unit_id_fkey(abbreviation), consumption_unit:units_of_measure!ingredients_consumption_unit_id_fkey(abbreviation)"
      )
      .eq("business_id", ctx.business.id)
      .eq("is_active", true)
      .order("name", { ascending: true }),
    supabase
      .from("inventories")
      .select("*")
      .eq("warehouse_id", ctx.warehouse.id),
    supabase
      .from("inventory_movements")
      .select(
        "id, item_type, movement_type, quantity_delta, unit_cost_usd, balance_after, notes, created_at, ingredient:ingredients(name, consumption_unit:units_of_measure!ingredients_consumption_unit_id_fkey(abbreviation)), product:products(name)"
      )
      .eq("warehouse_id", ctx.warehouse.id)
      .order("created_at", { ascending: false })
      .limit(100),
  ]);

  const categories: CategoryOption[] = (catRes.data ?? []).map((c) => ({
    id: c.id,
    name: c.name,
    color: c.color || "#E07A16",
  }));

  const catMap = new Map(categories.map((c) => [c.id, c]));

  const invByIng = new Map(
    (invRes.data ?? [])
      .filter((r) => r.ingredient_id)
      .map((r) => [r.ingredient_id as string, r])
  );
  const invByProd = new Map(
    (invRes.data ?? [])
      .filter((r) => r.product_id)
      .map((r) => [r.product_id as string, r])
  );

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const products: ProductInventoryItem[] = (prodRes.data ?? []).map((p: any) => {
    const inv = invByProd.get(p.id);
    const cat = p.category_id ? catMap.get(p.category_id) : null;
    const isDirectStock = Boolean(p.track_inventory) && !p.has_recipe && p.product_type !== "combo";
    const unitCost = Number(
      inv?.avg_unit_cost_usd ?? p.calculated_cost_usd ?? p.manual_cost_usd ?? 0
    );

    return {
      id: p.id,
      sku: p.sku,
      name: p.name,
      imageUrl: p.image_url,
      categoryId: p.category_id,
      categoryName: cat?.name ?? "General",
      categoryColor: cat?.color ?? "#E07A16",
      productType: p.product_type,
      salePriceUsd: Number(p.sale_price_usd ?? 0),
      unitCostUsd: unitCost,
      trackInventory: isDirectStock,
      hasRecipe: Boolean(p.has_recipe),
      quantityOnHand: Number(inv?.quantity_on_hand ?? 0),
      minStock: Number(inv?.min_stock ?? p.min_stock ?? 0),
      isAvailable: Boolean(p.is_available),
    };
  });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const ingredients: IngredientStockItem[] = (ingRes.data ?? []).map((ing: any) => {
    const inv = invByIng.get(ing.id);
    return {
      itemId: ing.id,
      name: ing.name,
      sku: ing.sku,
      categoryLabel: ing.category_label || "Insumo",
      quantityOnHand: Number(inv?.quantity_on_hand ?? 0),
      minStock: Number(inv?.min_stock ?? ing.min_stock ?? 0),
      avgUnitCostUsd: Number(inv?.avg_unit_cost_usd ?? ing.current_unit_cost_usd ?? 0),
      purchaseUnitAbbr: ing.purchase_unit?.abbreviation ?? "un",
      consumptionUnitAbbr: ing.consumption_unit?.abbreviation ?? "un",
      conversionFactor: Number(ing.conversion_factor ?? 1),
    };
  });

  return (
    <InventoryView
      businessId={ctx.business.id}
      branchId={ctx.branch.id}
      warehouseId={ctx.warehouse.id}
      warehouseName={ctx.warehouse.name}
      exchangeRate={ctx.exchangeRate.rate}
      categories={categories}
      products={products}
      ingredients={ingredients}
      movements={(movRes.data ?? []) as unknown as MovementRow[]}
    />
  );
}
