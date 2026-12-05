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
  revalidatePath("/");
  return { success: true, result: data };
}
