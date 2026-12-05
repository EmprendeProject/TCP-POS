import { createClient } from "@supabase/supabase-js";
import { getSupabaseConfig } from "./config";

function cleanEnv(val?: string): string {
  if (!val) return "";
  return val.trim().replace(/^['"]|['"]$/g, "").trim();
}

export function isAdminClientConfigured(): boolean {
  const { hasValidUrl } = getSupabaseConfig();
  const secretKey =
    cleanEnv(process.env.SUPABASE_SECRET_KEY) ||
    cleanEnv(process.env.SUPABASE_SERVICE_ROLE_KEY);
  return hasValidUrl && secretKey.length > 10;
}

/**
 * SERVER-ONLY Supabase admin client (uses SUPABASE_SECRET_KEY).
 * Call ONLY after validating the authenticated caller's session & RBAC permissions.
 */
export function createAdminSupabaseClient() {
  const { url, hasValidUrl } = getSupabaseConfig();
  const secretKey =
    cleanEnv(process.env.SUPABASE_SECRET_KEY) ||
    cleanEnv(process.env.SUPABASE_SERVICE_ROLE_KEY);

  if (!hasValidUrl || !secretKey) {
    throw new Error(
      "SUPABASE_SECRET_KEY no está configurada en el servidor (.env.local / Vercel)."
    );
  }

  return createClient(url, secretKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}
