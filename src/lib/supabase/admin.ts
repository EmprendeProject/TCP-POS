import { createClient } from "@supabase/supabase-js";
import { getSupabaseConfig } from "./config";

function cleanEnv(val?: string): string {
  if (!val) return "";
  return val.trim().replace(/^['"]|['"]$/g, "").trim();
}

function getSecretKey(): string {
  return cleanEnv(process.env.SUPABASE_SECRET_KEY) || cleanEnv(process.env.SUPABASE_SERVICE_ROLE_KEY);
}

export function isAdminClientConfigured(): boolean {
  const { url } = getSupabaseConfig();
  return url.startsWith("https://") && getSecretKey().length > 10;
}

/**
 * Cliente de Supabase con permisos de servicio (SOLO servidor).
 * Usar únicamente después de validar sesión/permisos o tokens de invitación en el servidor.
 */
export function createAdminSupabaseClient() {
  const { url } = getSupabaseConfig();
  const secretKey = getSecretKey();

  if (!url.startsWith("https://") || !secretKey) {
    throw new Error("Falta SUPABASE_SECRET_KEY en el servidor (.env.local o variables de entorno de Vercel).");
  }

  return createClient(url, secretKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}
