"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getAppContext } from "@/lib/context";
import { isAdminClientConfigured } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import {
  AGENT_API_KEYS_CONFIG_KEY,
  generateApiKey,
  parseStoredApiKeys,
  toPublicKey,
  type PublicAgentApiKey,
  type StoredAgentApiKey,
} from "./keys";

async function readKeysRow(businessId: string) {
  const supabase = await createServerSupabaseClient();
  const { data } = await supabase
    .from("configurations")
    .select("id, value_json")
    .eq("business_id", businessId)
    .is("branch_id", null)
    .eq("key", AGENT_API_KEYS_CONFIG_KEY)
    .maybeSingle();
  return { supabase, row: data, keys: parseStoredApiKeys(data?.value_json) };
}

async function saveKeysRow(businessId: string, userId: string, rowId: string | undefined, keys: StoredAgentApiKey[]) {
  const supabase = await createServerSupabaseClient();
  if (rowId) {
    const { error } = await supabase
      .from("configurations")
      .update({ value_json: keys, updated_by: userId, updated_at: new Date().toISOString() })
      .eq("id", rowId);
    if (error) throw new Error(error.message);
  } else {
    const { error } = await supabase.from("configurations").insert({
      business_id: businessId,
      branch_id: null,
      key: AGENT_API_KEYS_CONFIG_KEY,
      value_json: keys,
      updated_by: userId,
    });
    if (error) throw new Error(error.message);
  }
}

export async function listAgentApiKeysAction(): Promise<{
  keys?: PublicAgentApiKey[];
  apiReady?: boolean;
  error?: string;
}> {
  const ctx = await getAppContext();
  if (!ctx.canManageBusiness) {
    return { error: "Solo el propietario o administrador puede gestionar llaves API." };
  }
  const { keys } = await readKeysRow(ctx.businessId);
  return {
    keys: keys.filter((k) => !k.revokedAt).map(toPublicKey),
    apiReady: isAdminClientConfigured(),
  };
}

const createKeySchema = z.object({
  name: z.string().trim().min(2, "Escribe un nombre para identificar esta llave (ej. ChatGPT).").max(60),
});

export async function createAgentApiKeyAction(input: {
  name: string;
}): Promise<{ rawToken?: string; key?: PublicAgentApiKey; error?: string }> {
  const parsed = createKeySchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.errors[0]?.message ?? "Nombre inválido." };

  const ctx = await getAppContext();
  if (!ctx.canManageBusiness) {
    return { error: "Solo el propietario o administrador puede crear llaves API." };
  }
  if (!isAdminClientConfigured()) {
    return { error: "Falta SUPABASE_SECRET_KEY en el servidor (.env.local o Vercel) para habilitar conexiones externas." };
  }

  try {
    const { supabase, row, keys } = await readKeysRow(ctx.businessId);
    const activeCount = keys.filter((k) => !k.revokedAt).length;
    if (activeCount >= 10) {
      return { error: "Ya tienes 10 llaves activas. Revoca una que no uses antes de crear otra." };
    }

    const { rawToken, record } = generateApiKey(parsed.data.name, ctx.userId);
    const next = [record, ...keys];
    await saveKeysRow(ctx.businessId, ctx.userId, row?.id, next);

    await supabase.from("audit_logs").insert({
      business_id: ctx.businessId,
      branch_id: ctx.branchId,
      actor_user_id: ctx.userId,
      action: "agent_api_key_created",
      entity_table: "configurations",
      new_data_json: { key_id: record.id, name: record.name, prefix: record.prefix },
    });

    revalidatePath("/", "layout");
    return { rawToken, key: toPublicKey(record) };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "No se pudo crear la llave API." };
  }
}

export async function revokeAgentApiKeyAction(id: string): Promise<{ error?: string }> {
  const ctx = await getAppContext();
  if (!ctx.canManageBusiness) {
    return { error: "Solo el propietario o administrador puede revocar llaves API." };
  }

  try {
    const { supabase, row, keys } = await readKeysRow(ctx.businessId);
    const target = keys.find((k) => k.id === id && !k.revokedAt);
    if (!target) return { error: "Llave no encontrada." };

    const next = keys.map((k) => (k.id === id ? { ...k, revokedAt: new Date().toISOString() } : k));
    await saveKeysRow(ctx.businessId, ctx.userId, row?.id, next);

    await supabase.from("audit_logs").insert({
      business_id: ctx.businessId,
      branch_id: ctx.branchId,
      actor_user_id: ctx.userId,
      action: "agent_api_key_revoked",
      entity_table: "configurations",
      new_data_json: { key_id: target.id, name: target.name, prefix: target.prefix },
    });

    revalidatePath("/", "layout");
    return {};
  } catch (err) {
    return { error: err instanceof Error ? err.message : "No se pudo revocar la llave." };
  }
}
