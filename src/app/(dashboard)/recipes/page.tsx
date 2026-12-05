import { getAppContext } from "@/lib/auth/context";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import {
  RecipesView,
  type IngredientDetail,
  type RecipeProductRow,
  type UnitRow,
} from "@/modules/recipes/recipes-view";

export const dynamic = "force-dynamic";

export default async function RecipesPage() {
  const ctx = await getAppContext();
  const supabase = await createServerSupabaseClient();

  const [unitsRes, ingRes, prodRes] = await Promise.all([
    supabase
      .from("units_of_measure")
      .select("id, code, name, abbreviation")
      .order("is_system", { ascending: false })
      .order("name", { ascending: true }),
    supabase
      .from("ingredients")
      .select(
        "*, purchase_unit:units_of_measure!ingredients_purchase_unit_id_fkey(abbreviation, name), consumption_unit:units_of_measure!ingredients_consumption_unit_id_fkey(abbreviation, name)"
      )
      .eq("business_id", ctx.business.id)
      .eq("is_active", true)
      .order("name", { ascending: true }),
    supabase
      .from("products")
      .select("id, name, product_type, sale_price_usd, calculated_cost_usd, target_margin_pct, has_recipe, recipes(id, yield_qty, waste_pct, packaging_cost_usd, other_direct_costs_usd, total_cost_usd, unit_cost_usd, notes, recipe_items(id, ingredient_id, quantity, waste_pct, is_packaging))")
      .eq("business_id", ctx.business.id)
      .eq("is_active", true)
      .order("name", { ascending: true }),
  ]);

  return (
    <RecipesView
      businessId={ctx.business.id}
      exchangeRate={ctx.exchangeRate.rate}
      units={(unitsRes.data ?? []) as UnitRow[]}
      ingredients={(ingRes.data ?? []) as unknown as IngredientDetail[]}
      products={(prodRes.data ?? []) as unknown as RecipeProductRow[]}
    />
  );
}
