export function getSupabaseConfig() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() || "";
  const publishableKey =
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim() ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim() ||
    "";

  const isConfigured =
    url.startsWith("https://") &&
    url.includes(".supabase.") &&
    publishableKey.length > 10;

  return {
    url,
    publishableKey,
    isConfigured,
  };
}
