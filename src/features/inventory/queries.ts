import type { AppContext } from "@/lib/context";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export type InvProduct = {
  id: string;
  name: string;
  sku: string | null;
  imageUrl: string | null;
  categoryId: string | null;
  categoryName: string | null;
  price: number;
  cost: number;
  minStock: number;
  /** null cuando el producto descuenta insumos por receta. */
  stock: number | null;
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
  sale_price_usd: number;
  manual_cost_usd: number;
  calculated_cost_usd: number;
  min_stock: number;
  has_recipe: boolean;
  categories: { name: string } | null;
};

export async function getInventoryData(ctx: AppContext): Promise<InventoryData> {
  const supabase = await createServerSupabaseClient();

  const [productsRes, categoriesRes, stockRes] = await Promise.all([
    supabase
      .from("products")
      .select(
        "id, name, sku, image_url, category_id, sale_price_usd, manual_cost_usd, calculated_cost_usd, min_stock, has_recipe, categories(name)"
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
  ]);

  const stockById = new Map<string, number>(
    (stockRes.data ?? []).map((r) => [r.product_id as string, Number(r.quantity_on_hand)])
  );

  return {
    products: ((productsRes.data ?? []) as unknown as ProductRow[]).map((p) => ({
      id: p.id,
      name: p.name,
      sku: p.sku,
      imageUrl: p.image_url,
      categoryId: p.category_id,
      categoryName: p.categories?.name ?? null,
      price: Number(p.sale_price_usd),
      cost: Number(p.calculated_cost_usd) || Number(p.manual_cost_usd) || 0,
      minStock: Number(p.min_stock),
      stock: p.has_recipe ? null : (stockById.get(p.id) ?? 0),
    })),
    categories: categoriesRes.data ?? [],
  };
}
