"use server";

import { revalidatePath } from "next/cache";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export async function createSupplierAction(input: {
  businessId: string;
  name: string;
  taxId?: string;
  phone?: string;
  email?: string;
  paymentTermsDays?: number;
}) {
  if (!input.name.trim()) return { error: "Nombre del proveedor requerido" };
  const supabase = await createServerSupabaseClient();
  const { error } = await supabase.from("suppliers").insert({
    business_id: input.businessId,
    name: input.name.trim(),
    tax_id: input.taxId?.trim() || null,
    phone: input.phone?.trim() || null,
    email: input.email?.trim() || null,
    payment_terms_days: Number(input.paymentTermsDays ?? 0),
  });
  if (error) return { error: error.message };
  revalidatePath("/suppliers");
  return { success: true };
}

export async function createBranchAction(input: {
  businessId: string;
  name: string;
  code: string;
  address?: string;
  phone?: string;
}) {
  if (!input.name.trim() || !input.code.trim()) {
    return { error: "Nombre y código de sucursal requeridos" };
  }
  const supabase = await createServerSupabaseClient();
  const { data: branch, error } = await supabase
    .from("branches")
    .insert({
      business_id: input.businessId,
      name: input.name.trim(),
      code: input.code.trim().toUpperCase(),
      address: input.address?.trim() || null,
      phone: input.phone?.trim() || null,
      is_main: false,
    })
    .select("id")
    .single();

  if (error || !branch) return { error: error?.message ?? "No se pudo crear sucursal" };

  // Provision default warehouse & cash register for the new branch
  await Promise.all([
    supabase.from("warehouses").insert({
      business_id: input.businessId,
      branch_id: branch.id,
      name: `Almacén ${input.name.trim()}`,
      is_default: true,
    }),
    supabase.from("cash_registers").insert({
      business_id: input.businessId,
      branch_id: branch.id,
      name: `Caja Principal ${input.name.trim()}`,
    }),
  ]);

  revalidatePath("/branches");
  revalidatePath("/", "layout");
  return { success: true };
}

export async function markNotificationReadAction(notificationId: string) {
  const supabase = await createServerSupabaseClient();
  await supabase
    .from("notifications")
    .update({ is_read: true })
    .eq("id", notificationId);
  revalidatePath("/automations");
  revalidatePath("/", "layout");
}

export async function markAllNotificationsReadAction(businessId: string) {
  const supabase = await createServerSupabaseClient();
  await supabase
    .from("notifications")
    .update({ is_read: true })
    .eq("business_id", businessId)
    .eq("is_read", false);
  revalidatePath("/automations");
  revalidatePath("/", "layout");
}
