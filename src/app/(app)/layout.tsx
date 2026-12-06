import { AppShell } from "@/components/shell/app-shell";
import { getAppContext } from "@/lib/context";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const ctx = await getAppContext();
  return (
    <AppShell
      info={{
        businessName: ctx.businessName,
        userName: ctx.fullName,
        email: ctx.email,
        roleName: ctx.roleName,
        permissions: ctx.permissions,
        rate: ctx.rate,
        rateUpdatedAt: ctx.rateUpdatedAt,
        autoRate: ctx.autoRate,
        cashOpen: ctx.openSession !== null,
      }}
    >
      {children}
    </AppShell>
  );
}
