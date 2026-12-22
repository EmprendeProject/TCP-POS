import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createAdminSupabaseClient, isAdminClientConfigured } from "@/lib/supabase/admin";
import type { OpenSession } from "@/lib/context";

export const AGENT_API_KEYS_CONFIG_KEY = "agent_api_keys";

export type StoredAgentApiKey = {
  id: string;
  name: string;
  prefix: string;
  hash: string;
  createdByUserId: string;
  createdAt: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
};

export type PublicAgentApiKey = Omit<StoredAgentApiKey, "hash">;

export type AgentExecutionContext = {
  /** "session" = usuario autenticado en el navegador (TCP AI); "api_key" = agente externo (ChatGPT / MCP). */
  mode: "session" | "api_key";
  sourceLabel: string;
  db: SupabaseClient;
  userId: string;
  businessId: string;
  businessName: string;
  businessSlug: string;
  businessPhone: string | null;
  branchId: string;
  branchName: string;
  warehouseId: string | null;
  rate: number;
  openSession: OpenSession | null;
};

export function hashApiKey(raw: string): string {
  return createHash("sha256").update(raw).digest("hex");
}

export function generateApiKey(name: string, createdByUserId: string): {
  rawToken: string;
  record: StoredAgentApiKey;
} {
  const rawToken = `tcp_${randomBytes(24).toString("hex")}`;
  const record: StoredAgentApiKey = {
    id: randomUUID(),
    name: name.trim().slice(0, 60) || "Agente IA",
    prefix: `${rawToken.slice(0, 12)}…${rawToken.slice(-4)}`,
    hash: hashApiKey(rawToken),
    createdByUserId,
    createdAt: new Date().toISOString(),
    lastUsedAt: null,
    revokedAt: null,
  };
  return { rawToken, record };
}

export function parseStoredApiKeys(raw: unknown): StoredAgentApiKey[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((item): StoredAgentApiKey | null => {
      if (!item || typeof item !== "object") return null;
      const o = item as Record<string, unknown>;
      if (typeof o.id !== "string" || typeof o.name !== "string" || typeof o.hash !== "string") return null;
      return {
        id: o.id,
        name: o.name,
        prefix: typeof o.prefix === "string" ? o.prefix : "tcp_…",
        hash: o.hash,
        createdByUserId: typeof o.createdByUserId === "string" ? o.createdByUserId : "",
        createdAt: typeof o.createdAt === "string" ? o.createdAt : new Date().toISOString(),
        lastUsedAt: typeof o.lastUsedAt === "string" ? o.lastUsedAt : null,
        revokedAt: typeof o.revokedAt === "string" ? o.revokedAt : null,
      };
    })
    .filter((k): k is StoredAgentApiKey => k !== null);
}

export function toPublicKey(k: StoredAgentApiKey): PublicAgentApiKey {
  const { hash: _hash, ...pub } = k;
  return pub;
}

function safeHashEqual(aHex: string, bHex: string): boolean {
  if (aHex.length !== bHex.length) return false;
  try {
    return timingSafeEqual(Buffer.from(aHex, "hex"), Buffer.from(bHex, "hex"));
  } catch {
    return false;
  }
}

export function extractBearerToken(request: Request): string | null {
  const auth = request.headers.get("authorization");
  if (auth) {
    const match = auth.match(/^Bearer\s+(.+)$/i);
    if (match?.[1]?.trim()) return match[1].trim();
  }
  const apiKeyHeader = request.headers.get("x-api-key")?.trim();
  if (apiKeyHeader) return apiKeyHeader;
  return null;
}

/**
 * Autentica un request externo (ChatGPT Custom GPT Actions o cliente MCP) mediante Bearer API Key
 * y construye su AgentExecutionContext aislado al negocio propietario de esa llave.
 */
export async function authenticateAgentRequest(
  request: Request
): Promise<{ ok: true; ctx: AgentExecutionContext; keyId: string } | { ok: false; status: number; error: string }> {
  if (!isAdminClientConfigured()) {
    return {
      ok: false,
      status: 503,
      error: "Falta configurar SUPABASE_SECRET_KEY en el servidor para habilitar la API de agentes.",
    };
  }

  const rawToken = extractBearerToken(request);
  if (!rawToken || !rawToken.startsWith("tcp_") || rawToken.length < 32) {
    return {
      ok: false,
      status: 401,
      error: "Falta una API Key válida en el encabezado Authorization: Bearer tcp_...",
    };
  }

  const candidateHash = hashApiKey(rawToken);
  const admin = createAdminSupabaseClient();

  const { data: rows, error } = await admin
    .from("configurations")
    .select("id, business_id, value_json")
    .is("branch_id", null)
    .eq("key", AGENT_API_KEYS_CONFIG_KEY);

  if (error) {
    return { ok: false, status: 500, error: "No se pudo validar la llave API." };
  }

  let matchedRow: { id: string; business_id: string; keys: StoredAgentApiKey[] } | null = null;
  let matchedKey: StoredAgentApiKey | null = null;

  for (const row of rows ?? []) {
    const keys = parseStoredApiKeys(row.value_json);
    for (const k of keys) {
      if (k.revokedAt) continue;
      if (safeHashEqual(k.hash, candidateHash)) {
        matchedRow = { id: row.id, business_id: row.business_id, keys };
        matchedKey = k;
        break;
      }
    }
    if (matchedKey) break;
  }

  if (!matchedRow || !matchedKey) {
    return { ok: false, status: 401, error: "API Key inválida o revocada." };
  }

  const { data: biz } = await admin
    .from("businesses")
    .select("id, name, slug, owner_user_id, phone")
    .eq("id", matchedRow.business_id)
    .eq("is_active", true)
    .maybeSingle();

  if (!biz) {
    return { ok: false, status: 403, error: "El negocio asociado a esta API Key no está activo." };
  }

  const { data: branch } = await admin
    .from("branches")
    .select("id, name")
    .eq("business_id", biz.id)
    .eq("is_active", true)
    .order("is_main", { ascending: false })
    .order("created_at")
    .limit(1)
    .maybeSingle();

  if (!branch) {
    return { ok: false, status: 400, error: "El negocio no tiene una sucursal activa." };
  }

  const [{ data: warehouse }, { data: rateRow }, { data: session }] = await Promise.all([
    admin
      .from("warehouses")
      .select("id")
      .eq("branch_id", branch.id)
      .eq("is_active", true)
      .order("is_default", { ascending: false })
      .limit(1)
      .maybeSingle(),
    admin
      .from("exchange_rates")
      .select("rate")
      .eq("business_id", biz.id)
      .eq("is_active", true)
      .order("effective_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    admin
      .from("cash_sessions")
      .select("id, cash_register_id, opened_at, opening_usd, opening_ves")
      .eq("business_id", biz.id)
      .eq("branch_id", branch.id)
      .eq("status", "open")
      .order("opened_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);

  // Actualizar lastUsedAt sin bloquear la operación.
  const nowIso = new Date().toISOString();
  const updatedKeys = matchedRow.keys.map((k) => (k.id === matchedKey!.id ? { ...k, lastUsedAt: nowIso } : k));
  void admin
    .from("configurations")
    .update({ value_json: updatedKeys, updated_at: nowIso })
    .eq("id", matchedRow.id);

  return {
    ok: true,
    keyId: matchedKey.id,
    ctx: {
      mode: "api_key",
      sourceLabel: `API Key (${matchedKey.name})`,
      db: admin,
      userId: matchedKey.createdByUserId || biz.owner_user_id,
      businessId: biz.id,
      businessName: biz.name,
      businessSlug: biz.slug,
      businessPhone: biz.phone ?? null,
      branchId: branch.id,
      branchName: branch.name,
      warehouseId: warehouse?.id ?? null,
      rate: Number(rateRow?.rate ?? 0),
      openSession: session
        ? {
            id: session.id,
            cashRegisterId: session.cash_register_id,
            openedAt: session.opened_at,
            openingUsd: Number(session.opening_usd),
            openingVes: Number(session.opening_ves),
          }
        : null,
    },
  };
}
