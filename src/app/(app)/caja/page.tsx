import { getAppContext, requirePagePermission } from "@/lib/context";
import { CashView } from "@/features/cash/cash-view";
import { getCashData } from "@/features/cash/queries";

export const metadata = { title: "Caja · TCP POS" };

export default async function CashPage() {
  const ctx = await getAppContext();
  requirePagePermission(ctx, "cash.operate");
  const data = await getCashData(ctx);
  return <CashView data={data} rate={ctx.rate} />;
}
