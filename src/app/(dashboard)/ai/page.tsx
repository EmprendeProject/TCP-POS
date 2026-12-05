import { subDays } from "date-fns";
import { getAppContext } from "@/lib/auth/context";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import {
  getActiveGeminiModel,
  isGeminiConfigured,
} from "@/lib/ai/gemini";
import { TcpAiView } from "@/modules/ai/tcp-ai-view";

export const dynamic = "force-dynamic";

export default async function TcpAiPage() {
  const ctx = await getAppContext();
  const supabase = await createServerSupabaseClient();

  const isAdminLike = ["superadmin", "admin", "manager"].includes(ctx.roleCode);
  const canViewFinance = isAdminLike || ctx.permissions.includes("finance.view");
  const canViewInventory = isAdminLike || ctx.permissions.includes("inventory.view");

  const days30Ago = subDays(new Date(), 30).toISOString();

  const [prodRes, salesRes, invRes] = await Promise.all([
    supabase
      .from("products")
      .select("id", { count: "exact", head: true })
      .eq("business_id", ctx.business.id)
      .eq("is_active", true),
    supabase
      .from("sales")
      .select("id", { count: "exact", head: true })
      .eq("business_id", ctx.business.id)
      .eq("status", "completed")
      .gte("created_at", days30Ago),
    canViewInventory
      ? supabase
          .from("inventories")
          .select("quantity_on_hand, min_stock")
          .eq("warehouse_id", ctx.warehouse.id)
      : Promise.resolve({ data: [] }),
  ]);

  const lowStockCount = (invRes.data ?? []).filter(
    (r) => Number(r.min_stock) > 0 && Number(r.quantity_on_hand) <= Number(r.min_stock)
  ).length;

  return (
    <TcpAiView
      businessName={ctx.business.name}
      branchName={ctx.branch.name}
      roleName={ctx.roleName}
      exchangeRate={ctx.exchangeRate.rate}
      geminiConfigured={isGeminiConfigured()}
      modelName={getActiveGeminiModel()}
      contextStats={{
        productsCount: prodRes.count ?? 0,
        lowStockCount,
        sales30dCount: salesRes.count ?? 0,
        canViewFinance,
        canViewInventory,
      }}
    />
  );
}
