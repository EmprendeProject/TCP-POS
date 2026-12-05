"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createServerSupabaseClient } from "@/lib/supabase/server";

const ingredientSchema = z.object({
  id: z.string().uuid().optional(),
  businessId: z.string().uuid(),
  sku: z.string().max(40).optional(),
  name: z.string().min(2, "Nombre requerido"),
  categoryLabel: z.string().default("Materia prima"),
  isPackaging: z.boolean().default(false),
  purchaseUnitId: z.string().uuid(),
  consumptionUnitId: z.string().uuid(),
  conversionFactor: z.coerce.number().positive("Factor de conversión > 0"),
  purchaseUnitCostUsd: z.coerce.number().min(0),
  wastePct: z.coerce.number().min(0).max(95).default(0),
  minStock: z.coerce.number().min(0).default(0),
});

export async function saveIngredientAction(input: z.infer<typeof ingredientSchema>) {
  const parsed = ingredientSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.errors[0]?.message ?? "Ingrediente inválido" };
  }

  const supabase = await createServerSupabaseClient();
  const d = parsed.data;
  const consumptionCost = Number(
    (d.purchaseUnitCostUsd / d.conversionFactor).toFixed(6)
  );

  const payload = {
    business_id: d.businessId,
    sku: d.sku?.trim() || null,
    name: d.name.trim(),
    category_label: d.categoryLabel.trim() || "Materia prima",
    is_packaging: d.isPackaging,
    purchase_unit_id: d.purchaseUnitId,
    consumption_unit_id: d.consumptionUnitId,
    conversion_factor: d.conversionFactor,
    purchase_unit_cost_usd: d.purchaseUnitCostUsd,
    current_unit_cost_usd: consumptionCost,
    waste_pct: d.wastePct,
    min_stock: d.minStock,
    updated_at: new Date().toISOString(),
  };

  if (d.id) {
    const { error } = await supabase
      .from("ingredients")
      .update(payload)
      .eq("id", d.id)
      .eq("business_id", d.businessId);
    if (error) return { error: error.message };
  } else {
    const { error } = await supabase.from("ingredients").insert(payload);
    if (error) return { error: error.message };
  }

  // Propagate new ingredient costs to all recipes & combos (preserving historical sales!)
  await supabase.rpc("recalculate_recipe_and_product_costs", {
    p_business_id: d.businessId,
  });

  revalidatePath("/recipes");
  revalidatePath("/products");
  revalidatePath("/inventory");
  return { success: true };
}

const recipeItemSchema = z.object({
  ingredient_id: z.string().uuid(),
  quantity: z.coerce.number().positive(),
  waste_pct: z.coerce.number().min(0).max(90).default(0),
  is_packaging: z.boolean().default(false),
});

const recipeSchema = z.object({
  businessId: z.string().uuid(),
  productId: z.string().uuid(),
  yieldQty: z.coerce.number().positive().default(1),
  wastePct: z.coerce.number().min(0).max(90).default(0),
  packagingCostUsd: z.coerce.number().min(0).default(0),
  otherDirectCostsUsd: z.coerce.number().min(0).default(0),
  notes: z.string().max(500).optional(),
  items: z.array(recipeItemSchema).min(1, "Agrega al menos un ingrediente"),
});

export async function saveRecipeAction(input: z.infer<typeof recipeSchema>) {
  const parsed = recipeSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.errors[0]?.message ?? "Ficha técnica inválida" };
  }

  const supabase = await createServerSupabaseClient();
  const d = parsed.data;

  const { data: recipe, error: recErr } = await supabase
    .from("recipes")
    .upsert(
      {
        business_id: d.businessId,
        product_id: d.productId,
        yield_qty: d.yieldQty,
        waste_pct: d.wastePct,
        packaging_cost_usd: d.packagingCostUsd,
        other_direct_costs_usd: d.otherDirectCostsUsd,
        notes: d.notes?.trim() || null,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "product_id" }
    )
    .select("id")
    .single();

  if (recErr || !recipe) {
    return { error: recErr?.message ?? "No se pudo guardar la receta" };
  }

  await supabase.from("recipe_items").delete().eq("recipe_id", recipe.id);

  const rows = d.items.map((item) => ({
    business_id: d.businessId,
    recipe_id: recipe.id,
    ingredient_id: item.ingredient_id,
    quantity: item.quantity,
    waste_pct: item.waste_pct,
    is_packaging: item.is_packaging,
  }));

  const { error: itemsErr } = await supabase.from("recipe_items").insert(rows);
  if (itemsErr) return { error: itemsErr.message };

  await supabase
    .from("products")
    .update({ has_recipe: true, track_inventory: false })
    .eq("id", d.productId)
    .eq("business_id", d.businessId);

  await supabase.rpc("recalculate_recipe_and_product_costs", {
    p_business_id: d.businessId,
  });

  revalidatePath("/recipes");
  revalidatePath("/products");
  revalidatePath("/pos");
  return { success: true };
}
