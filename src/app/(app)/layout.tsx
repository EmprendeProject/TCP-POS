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
        rate: ctx.rate,
        rateUpdatedAt: ctx.rateUpdatedAt,
        cashOpen: ctx.openSession !== null,
      }}
    >
      {children}
    </AppShell>
  );
}
