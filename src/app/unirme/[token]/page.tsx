import Link from "next/link";
import { AuthLayout } from "@/features/auth/auth-layout";
import { lookupInviteByToken } from "@/features/employees/actions";
import { JoinInviteForm } from "@/features/employees/join-form";
import { isAppPermission } from "@/lib/permissions";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { ButtonLink } from "@/components/ui/button";

export const metadata = { title: "Unirme al equipo · TCP POS" };

export default async function JoinTeamPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const found = await lookupInviteByToken(token);

  if (!found) {
    return (
      <AuthLayout
        title="Enlace vencido"
        subtitle="Esta invitación ya fue usada o expiró. Pide un enlace nuevo al administrador."
        footer={
          <>
            ¿Ya tienes cuenta? <Link href="/login">Inicia sesión</Link>
          </>
        }
      >
        <ButtonLink href="/login" size="lg" block>
          Ir a iniciar sesión
        </ButtonLink>
      </AuthLayout>
    );
  }

  const { payload } = found;
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  let alreadyMember = false;
  let businessLogoUrl: string | null = null;
  const admin = createAdminSupabaseClient();
  const [{ data: biz }, { data: emp }] = await Promise.all([
    admin.from("businesses").select("owner_user_id, logo_url").eq("id", payload.businessId).maybeSingle(),
    user
      ? admin
          .from("employees")
          .select("id")
          .eq("business_id", payload.businessId)
          .eq("user_id", user.id)
          .eq("status", "active")
          .maybeSingle()
      : Promise.resolve({ data: null }),
  ]);
  businessLogoUrl = biz?.logo_url ?? null;
  if (user) {
    alreadyMember = biz?.owner_user_id === user.id || Boolean(emp);
  }

  const permissions = Array.isArray(payload.effectivePermissions)
    ? payload.effectivePermissions.filter(isAppPermission)
    : [];

  return (
    <AuthLayout
      title={`Únete a ${payload.businessName}`}
      subtitle={`${payload.createdByName} te invitó como ${payload.roleName}. Podrás usar el POS en la PC y en tu teléfono.`}
      brandLogoUrl={businessLogoUrl}
      brandName={payload.businessName}
      footer={
        <>
          ¿Ya tienes acceso? <Link href="/login">Inicia sesión</Link>
        </>
      }
    >
      <JoinInviteForm
        token={payload.token}
        businessName={payload.businessName}
        roleName={payload.roleName}
        defaultName={payload.employeeName ?? ""}
        permissions={permissions}
        signedInEmail={user?.email ?? null}
        alreadyMember={alreadyMember}
      />
    </AuthLayout>
  );
}
