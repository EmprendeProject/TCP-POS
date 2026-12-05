import { getAppContext } from "@/lib/auth/context";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import {
  InventoryView,
  type MovementRow,
  type StockItemView,
} from "@/modules/inventory/inventory-view";

export const dynamic = "force-dynamic";

export default async function InventoryPage() {
  const ctx = await getAppContext();
  const supabase = await createServerSupabaseClient();

  const [ingRes, prodRes, invRes, movRes] = await Promise.all([
    supabase
      .from("ingredients")
      .select(
        "id, sku, name, category_label, min_stock, current_unit_cost_usd, conversion_factor, purchase_unit:units_of_measure!ingredients_purchase_unit_id_fkey(abbreviation), consumption_unit:units_of_measure!ingredients_consumption_unit_id_fkey(abbreviation)"
      )
      .eq("business_id", ctx.business.id)
      .eq("is_active", true)
      .order("name", { ascending: true }),
    supabase
      .from("products")
      .select("id, sku, name, min_stock, calculated_cost_usd, manual_cost_usd")
      .eq("business_id", ctx.business.id)
      .eq("is_active", true)
      .eq("track_inventory", true)
      .eq("has_recipe", false)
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
      .limit(80),
  ]);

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
  const ingItems: StockItemView[] = (ingRes.data ?? []).map((ing: any) => {
    const inv = invByIng.get(ing.id);
    return {
      itemType: "ingredient",
      itemId: ing.id,
      name: ing.name,
      sku: ing.sku,
      categoryLabel: ing.category_label || "Materia prima",
      quantityOnHand: Number(inv?.quantity_on_hand ?? 0),
      minStock: Number(inv?.min_stock ?? ing.min_stock ?? 0),
      avgUnitCostUsd: Number(inv?.avg_unit_cost_usd ?? ing.current_unit_cost_usd ?? 0),
      purchaseUnitAbbr: ing.purchase_unit?.abbreviation ?? "un",
      consumptionUnitAbbr: ing.consumption_unit?.abbreviation ?? "un",
      conversionFactor: Number(ing.conversion_factor ?? 1),
    };
  });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const prodItems: StockItemView[] = (prodRes.data ?? []).map((p: any) => {
    const inv = invByProd.get(p.id);
    return {
      itemType: "product",
      itemId: p.id,
      name: p.name,
      sku: p.sku,
      categoryLabel: "Producto terminado",
      quantityOnHand: Number(inv?.quantity_on_hand ?? 0),
      minStock: Number(inv?.min_stock ?? p.min_stock ?? 0),
      avgUnitCostUsd: Number(inv?.avg_unit_cost_usd ?? p.calculated_cost_usd ?? p.manual_cost_usd ?? 0),
      purchaseUnitAbbr: "un",
      consumptionUnitAbbr: "un",
      conversionFactor: 1,
    };
  });

  return (
    <InventoryView
      businessId={ctx.business.id}
      branchId={ctx.branch.id}
      warehouseId={ctx.warehouse.id}
      warehouseName={ctx.warehouse.name}
      exchangeRate={ctx.exchangeRate.rate}
      items={[...ingItems, ...prodItems]}
      movements={(movRes.data ?? []) as unknown as MovementRow[]}
    />
  );
}
