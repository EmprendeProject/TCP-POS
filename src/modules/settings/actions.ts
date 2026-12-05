"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createServerSupabaseClient } from "@/lib/supabase/server";

const settingsSchema = z.object({
  businessId: z.string().uuid(),
  name: z.string().min(2),
  taxId: z.string().optional(),
  phone: z.string().optional(),
  address: z.string().optional(),
  primaryColor: z.string().regex(/^#[0-9A-Fa-f]{6}$/),
  fiscalDisclaimer: z.string().min(5),
});

export async function updateBusinessSettingsAction(
  input: z.infer<typeof settingsSchema>
) {
  const parsed = settingsSchema.safeParse(input);
  if (!parsed.success) return { error: "Datos de configuración inválidos" };

  const supabase = await createServerSupabaseClient();
  const d = parsed.data;

  const { error } = await supabase
    .from("businesses")
    .update({
      name: d.name.trim(),
      tax_id: d.taxId?.trim() || null,
      phone: d.phone?.trim() || null,
      address: d.address?.trim() || null,
      branding_json: { primaryColor: d.primaryColor },
      updated_at: new Date().toISOString(),
    })
    .eq("id", d.businessId);

  if (error) return { error: error.message };

  await supabase.from("configurations").upsert(
    {
      business_id: d.businessId,
      branch_id: null,
      key: "receipt",
      value_json: {
        headerText: d.name.trim(),
        fiscalDisclaimer: d.fiscalDisclaimer.trim(),
      },
      updated_at: new Date().toISOString(),
    },
    { onConflict: "business_id,branch_id,key" }
  );

  revalidatePath("/", "layout");
  revalidatePath("/settings");
  return { success: true };
}

export async function loadDemoDataAction(
  businessId: string,
  branchId: string,
  warehouseId: string
) {
  const supabase = await createServerSupabaseClient();
  const { error } = await supabase.rpc("load_tcp_demo_data", {
    p_business_id: businessId,
    p_branch_id: branchId,
    p_warehouse_id: warehouseId,
  });
  if (error) return { error: error.message };
  revalidatePath("/", "layout");
  return { success: true };
}

export async function clearDemoDataAction(businessId: string) {
  const supabase = await createServerSupabaseClient();
  const { error } = await supabase.rpc("clear_tcp_demo_data", {
    p_business_id: businessId,
  });
  if (error) return { error: error.message };
  revalidatePath("/", "layout");
  return { success: true };
}
