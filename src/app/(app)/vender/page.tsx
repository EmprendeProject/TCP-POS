import { getAppContext } from "@/lib/context";
import { PosView } from "@/features/pos/pos-view";
import { getPosData } from "@/features/pos/queries";

export const metadata = { title: "Vender · TCP POS" };

export default async function SellPage() {
  const ctx = await getAppContext();
  const data = await getPosData(ctx);
  return <PosView data={data} rate={ctx.rate} cashOpen={ctx.openSession !== null} businessId={ctx.businessId} />;
}
