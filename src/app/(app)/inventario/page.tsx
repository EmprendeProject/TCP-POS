import { getAppContext, requirePagePermission } from "@/lib/context";
import { hasPermission } from "@/lib/permissions";
import { InventoryView } from "@/features/inventory/inventory-view";
import { getInventoryData } from "@/features/inventory/queries";

export const metadata = { title: "Inventario · TCP POS" };

export default async function InventoryPage() {
  const ctx = await getAppContext();
  requirePagePermission(ctx, "inventory.view");
  const data = await getInventoryData(ctx);
  return (
    <InventoryView
      data={data}
      canManageProducts={hasPermission(ctx.permissions, "products.manage")}
      canAdjustStock={hasPermission(ctx.permissions, "inventory.adjust")}
    />
  );
}
