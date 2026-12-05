"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { slugify } from "@/lib/utils";

const categorySchema = z.object({
  businessId: z.string().uuid(),
  name: z.string().min(2, "Nombre muy corto").max(60),
  color: z.string().regex(/^#[0-9A-Fa-f]{6}$/).default("#EA580C"),
});

export async function createCategoryAction(input: z.infer<typeof categorySchema>) {
  const parsed = categorySchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.errors[0]?.message ?? "Datos inválidos" };
  }
  const supabase = await createServerSupabaseClient();
  const slug = `${slugify(parsed.data.name)}-${Math.floor(100 + Math.random() * 900)}`;

  const { error } = await supabase.from("categories").insert({
    business_id: parsed.data.businessId,
    name: parsed.data.name.trim(),
    slug,
    color: parsed.data.color,
  });

  if (error) return { error: error.message };
  revalidatePath("/products");
  revalidatePath("/pos");
  return { success: true };
}

const comboItemInputSchema = z.object({
  item_type: z.enum(["product", "ingredient"]),
  component_product_id: z.string().uuid().nullable().optional(),
  ingredient_id: z.string().uuid().nullable().optional(),
  quantity: z.coerce.number().positive(),
  exclude_component_packaging: z.boolean().default(true),
});

const productSchema = z.object({
  id: z.string().uuid().optional(),
  businessId: z.string().uuid(),
  categoryId: z.string().uuid().nullable().optional(),
  sku: z.string().max(40).optional(),
  barcode: z.string().max(60).optional(),
  name: z.string().min(2, "Ingresa el nombre del producto"),
  description: z.string().max(400).optional(),
  imageUrl: z.string().optional(),
  productType: z.enum(["simple", "combo", "addon", "variant"]),
  salePriceUsd: z.coerce.number().min(0),
  manualCostUsd: z.coerce.number().min(0).default(0),
  targetMarginPct: z.coerce.number().min(1).max(95).default(55),
  hasRecipe: z.boolean().default(false),
  trackInventory: z.boolean().default(false),
  minStock: z.coerce.number().min(0).default(0),
  isAvailable: z.boolean().default(true),
  isActive: z.boolean().default(true),
  comboItems: z.array(comboItemInputSchema).optional(),
  addonIds: z.array(z.string().uuid()).optional(),
});

export async function saveProductAction(input: z.infer<typeof productSchema>) {
  const parsed = productSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.errors[0]?.message ?? "Datos de producto inválidos" };
  }

  const supabase = await createServerSupabaseClient();
  const d = parsed.data;

  const payload = {
    business_id: d.businessId,
    category_id: d.categoryId || null,
    sku: d.sku?.trim() || null,
    barcode: d.barcode?.trim() || null,
    name: d.name.trim(),
    description: d.description?.trim() || null,
    image_url: d.imageUrl?.trim() || null,
    product_type: d.productType,
    sale_price_usd: d.salePriceUsd,
    manual_cost_usd: d.manualCostUsd,
    calculated_cost_usd: d.hasRecipe || d.productType === "combo" ? undefined : d.manualCostUsd,
    target_margin_pct: d.targetMarginPct,
    has_recipe: d.productType === "combo" ? false : d.hasRecipe,
    track_inventory: d.productType === "combo" || d.hasRecipe ? false : d.trackInventory,
    min_stock: d.minStock,
    is_available: d.isAvailable,
    is_active: d.isActive,
    updated_at: new Date().toISOString(),
  };

  let productId = d.id;

  if (productId) {
    const { error } = await supabase
      .from("products")
      .update(payload)
      .eq("id", productId)
      .eq("business_id", d.businessId);
    if (error) return { error: error.message };
  } else {
    const { data, error } = await supabase
      .from("products")
      .insert({
        ...payload,
        calculated_cost_usd: d.manualCostUsd,
      })
      .select("id")
      .single();
    if (error) return { error: error.message };
    productId = data.id;
  }

  // Save combo components if productType === 'combo'
  if (d.productType === "combo" && productId && d.comboItems) {
    await supabase.from("combo_items").delete().eq("combo_product_id", productId);
    if (d.comboItems.length > 0) {
      const rows = d.comboItems.map((ci) => ({
        business_id: d.businessId,
        combo_product_id: productId!,
        item_type: ci.item_type,
        component_product_id: ci.item_type === "product" ? ci.component_product_id : null,
        ingredient_id: ci.item_type === "ingredient" ? ci.ingredient_id : null,
        quantity: ci.quantity,
        exclude_component_packaging: ci.exclude_component_packaging,
      }));
      const { error: ciErr } = await supabase.from("combo_items").insert(rows);
      if (ciErr) return { error: ciErr.message };
    }
  }

  // Save allowed addons
  if (productId && d.addonIds) {
    await supabase.from("product_addons").delete().eq("product_id", productId);
    if (d.addonIds.length > 0) {
      const addonRows = d.addonIds.map((addonId) => ({
        business_id: d.businessId,
        product_id: productId!,
        addon_product_id: addonId,
      }));
      await supabase.from("product_addons").insert(addonRows);
    }
  }

  // Recalculate combo & recipe costs in PostgreSQL
  await supabase.rpc("recalculate_recipe_and_product_costs", {
    p_business_id: d.businessId,
  });

  revalidatePath("/products");
  revalidatePath("/recipes");
  revalidatePath("/pos");
  return { success: true, productId };
}

export async function toggleProductAvailabilityAction(
  businessId: string,
  productId: string,
  isAvailable: boolean
) {
  const supabase = await createServerSupabaseClient();
  const { error } = await supabase
    .from("products")
    .update({ is_available: isAvailable, updated_at: new Date().toISOString() })
    .eq("id", productId)
    .eq("business_id", businessId);

  if (error) return { error: error.message };
  revalidatePath("/products");
  revalidatePath("/pos");
  return { success: true };
}
