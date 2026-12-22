import { AppShell } from "@/components/shell/app-shell";
import { isGeminiConfigured } from "@/features/ai/gemini";
import { resolveBrandAccent } from "@/lib/branding";
import { getAppContext } from "@/lib/context";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const ctx = await getAppContext();
  const accent = resolveBrandAccent(ctx.brandColor);
  const customBrandCss =
    accent.id !== "lime"
      ? `:root{--lime:${accent.lime};--lime-strong:${accent.strong};--lime-soft:${accent.soft};--lime-ink:${accent.ink};}`
      : null;

  return (
    <>
      {customBrandCss && <style>{customBrandCss}</style>}
      <AppShell
        info={{
          businessName: ctx.businessName,
          businessLogoUrl: ctx.businessLogoUrl,
          businessTaxId: ctx.businessTaxId,
          businessPhone: ctx.businessPhone,
          businessAddress: ctx.businessAddress,
          brandColor: accent.lime,
          branchName: ctx.branchName,
          userName: ctx.fullName,
          userPhone: ctx.phone,
          avatarUrl: ctx.avatarUrl,
          email: ctx.email,
          roleName: ctx.roleName,
          canManageBusiness: ctx.canManageBusiness,
          permissions: ctx.permissions,
          rate: ctx.rate,
          rateUpdatedAt: ctx.rateUpdatedAt,
          autoRate: ctx.autoRate,
          cashOpen: ctx.openSession !== null,
          aiConfigured: isGeminiConfigured(),
        }}
      >
        {children}
      </AppShell>
    </>
  );
}
