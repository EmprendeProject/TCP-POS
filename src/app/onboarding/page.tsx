import { redirect } from "next/navigation";
import { AuthLayout } from "@/features/auth/auth-layout";
import { OnboardingForm } from "@/features/auth/auth-forms";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export const metadata = { title: "Tu negocio · TCP POS" };

export default async function OnboardingPage() {
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { count } = await supabase
    .from("businesses")
    .select("id", { count: "exact", head: true })
    .eq("is_active", true);
  if ((count ?? 0) > 0) redirect("/");

  return (
    <AuthLayout title="Tu negocio" subtitle="Solo necesitamos tres datos para preparar tu caja.">
      <OnboardingForm defaultName={(user.user_metadata?.full_name as string | undefined) ?? ""} />
    </AuthLayout>
  );
}
