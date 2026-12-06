import { getAppContext } from "@/lib/context";
import { InventoryView } from "@/features/inventory/inventory-view";
import { getInventoryData } from "@/features/inventory/queries";

export const metadata = { title: "Inventario · TCP POS" };

export default async function InventoryPage() {
  const ctx = await getAppContext();
  const data = await getInventoryData(ctx);
  return <InventoryView data={data} />;
}
