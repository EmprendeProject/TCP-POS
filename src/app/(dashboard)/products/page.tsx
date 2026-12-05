import { getAppContext } from "@/lib/auth/context";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import {
  ProductsView,
  type CategoryRow,
  type IngredientOption,
  type ProductRow,
} from "@/modules/products/products-view";

export const dynamic = "force-dynamic";

export default async function ProductsPage() {
  const ctx = await getAppContext();
  const supabase = await createServerSupabaseClient();

  const [catRes, prodRes, ingRes] = await Promise.all([
    supabase
      .from("categories")
      .select("id, name, color")
      .eq("business_id", ctx.business.id)
      .eq("is_active", true)
      .order("sort_order", { ascending: true })
      .order("name", { ascending: true }),
    supabase
      .from("products")
      .select("*, combo_items(*), product_addons(addon_product_id)")
      .eq("business_id", ctx.business.id)
      .eq("is_active", true)
      .order("created_at", { ascending: false }),
    supabase
      .from("ingredients")
      .select("id, name, current_unit_cost_usd, consumption_unit:units_of_measure!ingredients_consumption_unit_id_fkey(abbreviation)")
      .eq("business_id", ctx.business.id)
      .eq("is_active", true)
      .order("name", { ascending: true }),
  ]);

  return (
    <ProductsView
      businessId={ctx.business.id}
      exchangeRate={ctx.exchangeRate.rate}
      categories={(catRes.data ?? []) as CategoryRow[]}
      products={(prodRes.data ?? []) as unknown as ProductRow[]}
      ingredients={(ingRes.data ?? []) as unknown as IngredientOption[]}
    />
  );
}
