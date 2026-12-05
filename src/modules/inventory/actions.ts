"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createServerSupabaseClient } from "@/lib/supabase/server";

const adjustSchema = z.object({
  businessId: z.string().uuid(),
  branchId: z.string().uuid(),
  warehouseId: z.string().uuid(),
  itemType: z.enum(["ingredient", "product"]),
  itemId: z.string().uuid(),
  movementType: z.enum([
    "purchase_in",
    "manual_in",
    "manual_out",
    "waste",
    "damaged",
    "expired",
    "physical_count",
  ]),
  inputQty: z.coerce.number().min(0, "La cantidad debe ser >= 0"),
  usePurchaseUnit: z.boolean().default(false),
  unitCostUsd: z.coerce.number().min(0).optional(),
  notes: z.string().max(300).optional(),
});

export async function adjustInventoryAction(input: z.infer<typeof adjustSchema>) {
  const parsed = adjustSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.errors[0]?.message ?? "Movimiento inválido" };
  }

  const supabase = await createServerSupabaseClient();
  const d = parsed.data;

  const { data, error } = await supabase.rpc("adjust_inventory_atomic", {
    p_business_id: d.businessId,
    p_branch_id: d.branchId,
    p_warehouse_id: d.warehouseId,
    p_item_type: d.itemType,
    p_item_id: d.itemId,
    p_movement_type: d.movementType,
    p_input_qty: d.inputQty,
    p_use_purchase_unit: d.usePurchaseUnit,
    p_unit_cost_usd: d.unitCostUsd ?? null,
    p_notes: d.notes?.trim() || null,
  });

  if (error) return { error: error.message };

  revalidatePath("/inventory");
  revalidatePath("/recipes");
  revalidatePath("/products");
  revalidatePath("/pos");
  revalidatePath("/");
  return { success: true, result: data };
}

const quickCreateRetailProductSchema = z.object({
  businessId: z.string().uuid(),
  branchId: z.string().uuid(),
  warehouseId: z.string().uuid(),
  name: z.string().min(2, "Ingresa el nombre del producto").max(120),
  categoryId: z.string().uuid().nullable().optional(),
  sku: z.string().max(40).optional(),
  imageUrl: z.string().max(500).optional(),
  salePriceUsd: z.coerce.number().min(0, "Precio inválido"),
  unitCostUsd: z.coerce.number().min(0, "Costo inválido").default(0),
  initialStock: z.coerce.number().min(0, "Stock inicial inválido").default(0),
  minStock: z.coerce.number().min(0, "Stock mínimo inválido").default(5),
});

export async function quickCreateRetailProductAction(
  input: z.infer<typeof quickCreateRetailProductSchema>
) {
  const parsed = quickCreateRetailProductSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.errors[0]?.message ?? "Datos de producto inválidos" };
  }

  const supabase = await createServerSupabaseClient();
  const d = parsed.data;

  const { data: created, error: createErr } = await supabase
    .from("products")
    .insert({
      business_id: d.businessId,
      category_id: d.categoryId || null,
      sku: d.sku?.trim() || null,
      name: d.name.trim(),
      image_url: d.imageUrl?.trim() || null,
      product_type: "simple",
      sale_price_usd: d.salePriceUsd,
      manual_cost_usd: d.unitCostUsd,
      calculated_cost_usd: d.unitCostUsd,
      has_recipe: false,
      track_inventory: true,
      min_stock: d.minStock,
      is_available: true,
      is_active: true,
    })
    .select("id")
    .single();

  if (createErr || !created) {
    return { error: createErr?.message ?? "No se pudo crear el producto" };
  }

  // Record initial stock in warehouse + Kardex atomically if > 0
  if (d.initialStock > 0) {
    const { error: stockErr } = await supabase.rpc("adjust_inventory_atomic", {
      p_business_id: d.businessId,
      p_branch_id: d.branchId,
      p_warehouse_id: d.warehouseId,
      p_item_type: "product",
      p_item_id: created.id,
      p_movement_type: "purchase_in",
      p_input_qty: d.initialStock,
      p_use_purchase_unit: false,
      p_unit_cost_usd: d.unitCostUsd,
      p_notes: "Stock inicial al crear producto",
    });

    if (stockErr) {
      return {
        error: `Producto creado, pero falló el stock inicial: ${stockErr.message}`,
      };
    }
  } else {
    // Ensure inventory row exists with 0 stock and configured min_stock
    await supabase.from("inventories").upsert(
      {
        business_id: d.businessId,
        branch_id: d.branchId,
        warehouse_id: d.warehouseId,
        item_type: "product",
        product_id: created.id,
        quantity_on_hand: 0,
        min_stock: d.minStock,
        avg_unit_cost_usd: d.unitCostUsd,
      },
      { onConflict: "warehouse_id,product_id" }
    );
  }

  revalidatePath("/inventory");
  revalidatePath("/products");
  revalidatePath("/pos");
  revalidatePath("/");
  return { success: true, productId: created.id };
}

const quickUpdateRetailProductSchema = z.object({
  businessId: z.string().uuid(),
  warehouseId: z.string().uuid(),
  productId: z.string().uuid(),
  name: z.string().min(2, "Ingresa el nombre").max(120),
  categoryId: z.string().uuid().nullable().optional(),
  sku: z.string().max(40).optional(),
  imageUrl: z.string().max(500).optional(),
  salePriceUsd: z.coerce.number().min(0),
  unitCostUsd: z.coerce.number().min(0),
  minStock: z.coerce.number().min(0),
  isAvailable: z.boolean().default(true),
  hasRecipeOrCombo: z.boolean().default(false),
});

export async function quickUpdateRetailProductAction(
  input: z.infer<typeof quickUpdateRetailProductSchema>
) {
  const parsed = quickUpdateRetailProductSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.errors[0]?.message ?? "Datos inválidos" };
  }

  const supabase = await createServerSupabaseClient();
  const d = parsed.data;

  const updatePayload: Record<string, unknown> = {
    name: d.name.trim(),
    category_id: d.categoryId || null,
    sku: d.sku?.trim() || null,
    image_url: d.imageUrl?.trim() || null,
    sale_price_usd: d.salePriceUsd,
    min_stock: d.minStock,
    is_available: d.isAvailable,
    updated_at: new Date().toISOString(),
  };

  if (!d.hasRecipeOrCombo) {
    updatePayload.manual_cost_usd = d.unitCostUsd;
    updatePayload.calculated_cost_usd = d.unitCostUsd;
  }

  const { error } = await supabase
    .from("products")
    .update(updatePayload)
    .eq("id", d.productId)
    .eq("business_id", d.businessId);

  if (error) return { error: error.message };

  if (!d.hasRecipeOrCombo) {
    await supabase
      .from("inventories")
      .update({
        min_stock: d.minStock,
        avg_unit_cost_usd: d.unitCostUsd,
        updated_at: new Date().toISOString(),
      })
      .eq("warehouse_id", d.warehouseId)
      .eq("product_id", d.productId);
  }

  revalidatePath("/inventory");
  revalidatePath("/products");
  revalidatePath("/pos");
  revalidatePath("/");
  return { success: true };
}
