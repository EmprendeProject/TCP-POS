"use server";

import { revalidatePath } from "next/cache";
import { getAppContext } from "@/lib/context";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export async function updateRateAction(rate: number): Promise<{ error?: string }> {
  if (!Number.isFinite(rate) || rate <= 0) return { error: "Ingresa una tasa mayor a cero." };

  const ctx = await getAppContext();
  const supabase = await createServerSupabaseClient();

  // Se conserva el historial: la tasa anterior queda inactiva.
  const { error: offError } = await supabase
    .from("exchange_rates")
    .update({ is_active: false })
    .eq("business_id", ctx.businessId)
    .eq("is_active", true);
  if (offError) return { error: offError.message };

  const { error } = await supabase.from("exchange_rates").insert({
    business_id: ctx.businessId,
    source: "bcv_official",
    rate,
    is_active: true,
    created_by: ctx.userId,
  });
  if (error) return { error: error.message };

  revalidatePath("/", "layout");
  return {};
}
