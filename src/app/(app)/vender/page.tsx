import { getAppContext, requirePagePermission } from "@/lib/context";
import { hasPermission } from "@/lib/permissions";
import { PosView } from "@/features/pos/pos-view";
import { getPosData } from "@/features/pos/queries";

export const metadata = { title: "Vender · TCP POS" };

export default async function SellPage() {
  const ctx = await getAppContext();
  requirePagePermission(ctx, "pos.sell");
  const data = await getPosData(ctx);
  return (
    <PosView
      data={data}
      rate={ctx.rate}
      cashOpen={ctx.openSession !== null}
      businessId={ctx.businessId}
      canDiscount={hasPermission(ctx.permissions, "pos.discount")}
      canOperateCash={hasPermission(ctx.permissions, "cash.operate")}
    />
  );
}
