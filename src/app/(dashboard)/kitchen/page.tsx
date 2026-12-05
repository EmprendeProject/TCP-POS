import { getAppContext } from "@/lib/auth/context";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { KdsView, type KdsOrderRow } from "@/modules/kitchen/kds-view";

export const dynamic = "force-dynamic";

export default async function KitchenPage() {
  const ctx = await getAppContext();
  const supabase = await createServerSupabaseClient();

  const { data } = await supabase
    .from("orders")
    .select("*")
    .eq("branch_id", ctx.branch.id)
    .in("kds_status", ["received", "preparing", "ready", "on_the_way"])
    .order("received_at", { ascending: true });

  return (
    <KdsView
      businessId={ctx.business.id}
      branchId={ctx.branch.id}
      initialOrders={(data ?? []) as unknown as KdsOrderRow[]}
    />
  );
}
