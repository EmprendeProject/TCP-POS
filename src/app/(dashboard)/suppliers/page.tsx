import { getAppContext } from "@/lib/auth/context";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { SuppliersView, type SupplierRow } from "@/modules/directory/suppliers-view";

export const dynamic = "force-dynamic";

export default async function SuppliersPage() {
  const ctx = await getAppContext();
  const supabase = await createServerSupabaseClient();
  const { data } = await supabase
    .from("suppliers")
    .select("*")
    .eq("business_id", ctx.business.id)
    .eq("is_active", true)
    .order("name", { ascending: true });

  return (
    <SuppliersView
      businessId={ctx.business.id}
      suppliers={(data ?? []) as SupplierRow[]}
    />
  );
}
