"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { resolveBrandAccent } from "@/lib/branding";
import { getAppContext } from "@/lib/context";
import { hasPermission } from "@/lib/permissions";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { isValidImageUrl, uploadMediaImage, type MediaFolder } from "@/lib/supabase/storage";
import {
  AUTO_RATE_CONFIG_KEY,
  fetchLiveRates,
  fetchTasaBCV,
  fetchTasaUSDT,
  type AutoRateConfig,
  type LiveRates,
} from "./rates";

export type RatePreset = "bcv" | "usdt" | "manual";

const PRESET_META: Record<RatePreset, { source: "bcv_auto" | "custom_manual"; notes: string | null }> = {
  bcv: { source: "bcv_auto", notes: "Dólar BCV oficial (DolarAPI)" },
  usdt: { source: "custom_manual", notes: "USDT Binance P2P (CriptoYa)" },
  manual: { source: "custom_manual", notes: null },
};

const autoRateSchema = z.object({
  enabled: z.boolean(),
  source: z.enum(["bcv", "usdt"]),
  intervalMinutes: z.union([z.literal(5), z.literal(15), z.literal(30), z.literal(60)]),
});

async function persistAutoRateConfig(businessId: string, userId: string, config: AutoRateConfig) {
  const supabase = await createServerSupabaseClient();
  const { data: existing } = await supabase
    .from("configurations")
    .select("id")
    .eq("business_id", businessId)
    .is("branch_id", null)
    .eq("key", AUTO_RATE_CONFIG_KEY)
    .maybeSingle();

  if (existing) {
    const { error } = await supabase
      .from("configurations")
      .update({ value_json: config, updated_by: userId, updated_at: new Date().toISOString() })
      .eq("id", existing.id);
    if (error) return error.message;
  } else {
    const { error } = await supabase.from("configurations").insert({
      business_id: businessId,
      branch_id: null,
      key: AUTO_RATE_CONFIG_KEY,
      value_json: config,
      updated_by: userId,
    });
    if (error) return error.message;
  }
  return null;
}

async function insertExchangeRate(
  businessId: string,
  userId: string,
  rate: number,
  source: "bcv_auto" | "custom_manual",
  notes: string | null
) {
  const supabase = await createServerSupabaseClient();
  const { error: offError } = await supabase
    .from("exchange_rates")
    .update({ is_active: false })
    .eq("business_id", businessId)
    .eq("is_active", true);
  if (offError) return offError.message;

  const { error } = await supabase.from("exchange_rates").insert({
    business_id: businessId,
    source,
    rate,
    is_active: true,
    notes,
    created_by: userId,
  });
  return error ? error.message : null;
}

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
  if (!hasPermission(ctx.permissions, "currency.update")) {
    return { error: "No tienes permiso para cambiar la tasa del día." };
  }

  const meta = PRESET_META[preset] ?? PRESET_META.manual;
  const err = await insertExchangeRate(ctx.businessId, ctx.userId, rate, meta.source, meta.notes);
  if (err) return { error: err };

  // Si guarda tasa manual, pausamos auto-sync para no sobrescribirla; si aplica BCV/USDT, alineamos la fuente.
  if (preset === "manual" && ctx.autoRate.enabled) {
    await persistAutoRateConfig(ctx.businessId, ctx.userId, { ...ctx.autoRate, enabled: false });
  } else if ((preset === "bcv" || preset === "usdt") && ctx.autoRate.enabled && ctx.autoRate.source !== preset) {
    await persistAutoRateConfig(ctx.businessId, ctx.userId, { ...ctx.autoRate, source: preset });
  }

  revalidatePath("/", "layout");
  return {};
}

export async function updateAutoRateConfigAction(
  input: AutoRateConfig
): Promise<{ error?: string; syncedRate?: number }> {
  const parsed = autoRateSchema.safeParse(input);
  if (!parsed.success) return { error: "Configuración de actualización automática inválida." };

  const ctx = await getAppContext();
  if (!hasPermission(ctx.permissions, "currency.update")) {
    return { error: "No tienes permiso para configurar la tasa automática." };
  }

  const next = parsed.data;
  const saveErr = await persistAutoRateConfig(ctx.businessId, ctx.userId, next);
  if (saveErr) return { error: saveErr };

  let syncedRate: number | undefined;
  if (next.enabled) {
    const quote = next.source === "usdt" ? await fetchTasaUSDT() : await fetchTasaBCV();
    if (quote && Math.abs(quote.rate - ctx.rate) >= 0.005) {
      const meta = PRESET_META[next.source];
      const err = await insertExchangeRate(ctx.businessId, ctx.userId, quote.rate, meta.source, meta.notes);
      if (!err) syncedRate = quote.rate;
    }
  }

  revalidatePath("/", "layout");
  return { syncedRate };
}

export async function syncAutoRateAction(options?: {
  force?: boolean;
}): Promise<{ updated: boolean; rate: number; source?: "bcv" | "usdt" }> {
  const ctx = await getAppContext();
  if (!ctx.autoRate.enabled) {
    return { updated: false, rate: ctx.rate };
  }

  if (!options?.force && ctx.rateUpdatedAt) {
    const ageMs = Date.now() - Date.parse(ctx.rateUpdatedAt);
    const minIntervalMs = ctx.autoRate.intervalMinutes * 60_000 - 15_000;
    if (Number.isFinite(ageMs) && ageMs < minIntervalMs) {
      return { updated: false, rate: ctx.rate, source: ctx.autoRate.source };
    }
  }

  const quote = ctx.autoRate.source === "usdt" ? await fetchTasaUSDT() : await fetchTasaBCV();
  if (!quote) {
    return { updated: false, rate: ctx.rate, source: ctx.autoRate.source };
  }

  if (Math.abs(quote.rate - ctx.rate) < 0.005) {
    return { updated: false, rate: ctx.rate, source: ctx.autoRate.source };
  }

  const meta =
    ctx.autoRate.source === "bcv"
      ? { source: "bcv_auto" as const, notes: "Actualización automática BCV (DolarAPI)" }
      : { source: "custom_manual" as const, notes: "Actualización automática USDT (CriptoYa)" };

  const err = await insertExchangeRate(ctx.businessId, ctx.userId, quote.rate, meta.source, meta.notes);
  if (err) {
    return { updated: false, rate: ctx.rate, source: ctx.autoRate.source };
  }

  revalidatePath("/", "layout");
  return { updated: true, rate: quote.rate, source: ctx.autoRate.source };
}

/* ---------- Carga de imágenes (logo, avatar y fotos de productos) ---------- */

const FOLDER_SCHEMA = z.enum(["branding", "avatars", "products"]);

export async function uploadImageAction(formData: FormData): Promise<{ url?: string; error?: string }> {
  const ctx = await getAppContext();
  const folderParsed = FOLDER_SCHEMA.safeParse(formData.get("folder"));
  if (!folderParsed.success) return { error: "Destino de imagen inválido." };
  const folder: MediaFolder = folderParsed.data;

  if (folder === "branding" && !ctx.canManageBusiness) {
    return { error: "Solo administradores pueden cambiar el logo del negocio." };
  }
  if (folder === "products" && !hasPermission(ctx.permissions, "products.manage")) {
    return { error: "No tienes permiso para gestionar fotos de productos." };
  }

  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) {
    return { error: "Selecciona una imagen válida." };
  }

  try {
    const url = await uploadMediaImage({ businessId: ctx.businessId, folder, file });
    return { url };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "No se pudo subir la imagen." };
  }
}

/* ---------- Personalización del perfil y negocio ---------- */

const profileSchema = z.object({
  fullName: z.string().trim().min(2, "Ingresa tu nombre.").max(120),
  phone: z.string().trim().max(40).optional(),
  avatarUrl: z.string().trim().max(500_000).nullable().optional(),
});

export async function updateProfileAction(input: z.infer<typeof profileSchema>): Promise<{ error?: string }> {
  const parsed = profileSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.errors[0]?.message ?? "Datos de perfil inválidos." };

  const d = parsed.data;
  const cleanAvatar = d.avatarUrl?.trim() || null;
  if (cleanAvatar && !isValidImageUrl(cleanAvatar)) {
    return { error: "La imagen de perfil no es válida." };
  }

  const ctx = await getAppContext();
  const supabase = await createServerSupabaseClient();

  const { error } = await supabase.from("users_profile").upsert(
    {
      id: ctx.userId,
      full_name: d.fullName,
      phone: d.phone || null,
      avatar_url: cleanAvatar,
      default_business_id: ctx.businessId,
      default_branch_id: ctx.branchId,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "id" }
  );
  if (error) return { error: error.message };

  // Sincronizamos el nombre y teléfono en el registro de empleado de este negocio.
  await supabase
    .from("employees")
    .update({ full_name: d.fullName, phone: d.phone || null, updated_at: new Date().toISOString() })
    .eq("business_id", ctx.businessId)
    .eq("user_id", ctx.userId);

  revalidatePath("/", "layout");
  return {};
}

const businessSchema = z.object({
  name: z.string().trim().min(2, "Ingresa el nombre del negocio.").max(120),
  branchName: z.string().trim().min(2, "Ingresa el nombre de la sucursal.").max(100),
  taxId: z.string().trim().max(40).optional(),
  phone: z.string().trim().max(40).optional(),
  address: z.string().trim().max(240).optional(),
  logoUrl: z.string().trim().max(500_000).nullable().optional(),
  primaryColor: z.string().trim().optional(),
});

export async function updateBusinessProfileAction(input: z.infer<typeof businessSchema>): Promise<{ error?: string }> {
  const parsed = businessSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.errors[0]?.message ?? "Datos del negocio inválidos." };

  const ctx = await getAppContext();
  if (!ctx.canManageBusiness) {
    return { error: "Solo el propietario o administrador puede personalizar el negocio." };
  }

  const d = parsed.data;
  const cleanLogo = d.logoUrl?.trim() || null;
  if (cleanLogo && !isValidImageUrl(cleanLogo)) {
    return { error: "El logo seleccionado no es válido." };
  }

  const accent = resolveBrandAccent(d.primaryColor);
  const supabase = await createServerSupabaseClient();

  const { error } = await supabase
    .from("businesses")
    .update({
      name: d.name,
      tax_id: d.taxId || null,
      phone: d.phone || null,
      address: d.address || null,
      logo_url: cleanLogo,
      branding_json: { primaryColor: accent.lime, accentName: accent.id },
      updated_at: new Date().toISOString(),
    })
    .eq("id", ctx.businessId);
  if (error) return { error: error.message };

  if (d.branchName !== ctx.branchName) {
    await supabase
      .from("branches")
      .update({ name: d.branchName, updated_at: new Date().toISOString() })
      .eq("id", ctx.branchId)
      .eq("business_id", ctx.businessId);
  }

  revalidatePath("/", "layout");
  return {};
}
