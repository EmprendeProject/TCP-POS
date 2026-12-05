import { getSupabaseConfig } from "@/lib/supabase/config";
import { LoginForm } from "@/modules/auth/login-form";

export const dynamic = "force-dynamic";

export default function LoginPage() {
  const { isConfigured, hasValidUrl, hasValidKey } = getSupabaseConfig();
  return (
    <LoginForm
      isConfigured={isConfigured}
      hasValidUrl={hasValidUrl}
      hasValidKey={hasValidKey}
    />
  );
}
