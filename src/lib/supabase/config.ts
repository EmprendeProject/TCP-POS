function cleanEnv(val?: string): string {
  if (!val) return "";
  return val.trim().replace(/^['"]|['"]$/g, "").trim();
}

export function getSupabaseConfig() {
  const url = (
    cleanEnv(process.env.NEXT_PUBLIC_SUPABASE_URL) || cleanEnv(process.env.SUPABASE_URL)
  )
    .replace(/\/rest\/v1\/?.*$/i, "")
    .replace(/\/+$/, "");

  const publishableKey =
    cleanEnv(process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY) ||
    cleanEnv(process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY);

  return {
    url,
    publishableKey,
    isConfigured: url.startsWith("https://") && publishableKey.length > 10,
  };
}
