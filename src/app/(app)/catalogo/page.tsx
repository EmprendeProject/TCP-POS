import { getAppContext, requirePagePermission } from "@/lib/context";
import { hasPermission } from "@/lib/permissions";
import { CatalogAdminView } from "@/features/catalog/catalog-admin-view";
import { getCatalogAdminData } from "@/features/catalog/queries";

export const metadata = { title: "Catálogo y lista de precios · TCP POS" };

export default async function CatalogPage() {
  const ctx = await getAppContext();
  requirePagePermission(ctx, "inventory.view");
  const data = await getCatalogAdminData(ctx);

  return (
    <CatalogAdminView
      data={data}
      canConfigure={ctx.canManageBusiness || hasPermission(ctx.permissions, "products.manage")}
      canEditSlug={ctx.canManageBusiness}
      canSell={hasPermission(ctx.permissions, "pos.sell")}
    />
  );
}
