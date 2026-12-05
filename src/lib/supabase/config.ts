function cleanEnv(val?: string): string {
  if (!val) return "";
  return val.trim().replace(/^['"]|['"]$/g, "").trim();
}

export function getSupabaseConfig() {
  const rawUrl =
    cleanEnv(process.env.NEXT_PUBLIC_SUPABASE_URL) ||
    cleanEnv(process.env.SUPABASE_URL);
  const url = rawUrl
    .replace(/\/rest\/v1\/?.*$/i, "")
    .replace(/\/+$/, "");

  const publishableKey =
    cleanEnv(process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY) ||
    cleanEnv(process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) ||
    cleanEnv(process.env.SUPABASE_PUBLISHABLE_KEY) ||
    cleanEnv(process.env.SUPABASE_ANON_KEY);

  const hasValidUrl = url.startsWith("https://") && url.length > 12;
  const hasValidKey = publishableKey.length > 10;

  return {
    url,
    publishableKey,
    hasValidUrl,
    hasValidKey,
    isConfigured: hasValidUrl && hasValidKey,
  };
}
