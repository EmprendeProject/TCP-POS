"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createServerSupabaseClient } from "@/lib/supabase/server";

const updateRateSchema = z.object({
  businessId: z.string().uuid(),
  rate: z.coerce.number().positive("La tasa debe ser mayor a cero"),
  source: z.enum(["bcv_official", "bcv_auto", "custom_manual"]),
  notes: z.string().max(240).optional(),
});

export async function updateExchangeRateAction(
  input: z.infer<typeof updateRateSchema>
) {
  const parsed = updateRateSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.errors[0]?.message ?? "Tasa inválida" };
  }

  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "Sesión expirada" };

  // Mark previous active rate inactive while preserving full immutable history
  await supabase
    .from("exchange_rates")
    .update({ is_active: false })
    .eq("business_id", parsed.data.businessId)
    .eq("is_active", true);

  const { error } = await supabase.from("exchange_rates").insert({
    business_id: parsed.data.businessId,
    source: parsed.data.source,
    rate: parsed.data.rate,
    is_active: true,
    notes: parsed.data.notes?.trim() || null,
    created_by: user.id,
  });

  if (error) return { error: error.message };

  await supabase.from("audit_logs").insert({
    business_id: parsed.data.businessId,
    actor_user_id: user.id,
    action: "exchange_rate_updated",
    entity_table: "exchange_rates",
    new_data_json: {
      rate: parsed.data.rate,
      source: parsed.data.source,
      notes: parsed.data.notes ?? null,
    },
  });

  revalidatePath("/", "layout");
  return { success: true };
}
