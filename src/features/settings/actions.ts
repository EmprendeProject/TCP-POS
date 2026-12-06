"use server";

import { revalidatePath } from "next/cache";
import { getAppContext } from "@/lib/context";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { fetchLiveRates, type LiveRates } from "./rates";

export type RatePreset = "bcv" | "usdt" | "manual";

const PRESET_META: Record<RatePreset, { source: "bcv_auto" | "custom_manual"; notes: string | null }> = {
  bcv: { source: "bcv_auto", notes: "Dólar BCV oficial (DolarAPI)" },
  usdt: { source: "custom_manual", notes: "USDT Binance P2P (CriptoYa)" },
  manual: { source: "custom_manual", notes: null },
};

export async function fetchLiveRatesAction(): Promise<{ data?: LiveRates; error?: string }> {
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "Tu sesión expiró. Vuelve a iniciar sesión." };

  const data = await fetchLiveRates();
  if (!data.bcv && !data.usdt) {
    return { data, error: "No se pudieron consultar las tasas en este momento. Puedes ingresarla manualmente." };
  }
  return { data };
}

export async function updateRateAction(rate: number, preset: RatePreset = "manual"): Promise<{ error?: string }> {
  if (!Number.isFinite(rate) || rate <= 0) return { error: "Ingresa una tasa mayor a cero." };

  const ctx = await getAppContext();
  const supabase = await createServerSupabaseClient();
  const meta = PRESET_META[preset] ?? PRESET_META.manual;

  // Se conserva el historial: la tasa anterior queda inactiva.
  const { error: offError } = await supabase
    .from("exchange_rates")
    .update({ is_active: false })
    .eq("business_id", ctx.businessId)
    .eq("is_active", true);
  if (offError) return { error: offError.message };

  const { error } = await supabase.from("exchange_rates").insert({
    business_id: ctx.businessId,
    source: meta.source,
    rate,
    is_active: true,
    notes: meta.notes,
    created_by: ctx.userId,
  });
  if (error) return { error: error.message };

  revalidatePath("/", "layout");
  return {};
}
