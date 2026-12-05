import { getAppContext } from "@/lib/auth/context";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { CustomersView, type CustomerRow } from "@/modules/directory/customers-view";

export const dynamic = "force-dynamic";

export default async function CustomersPage() {
  const ctx = await getAppContext();
  const supabase = await createServerSupabaseClient();
  const { data } = await supabase
    .from("customers")
    .select("*")
    .eq("business_id", ctx.business.id)
    .order("total_spent_usd", { ascending: false });

  return (
    <CustomersView
      businessId={ctx.business.id}
      customers={(data ?? []) as CustomerRow[]}
    />
  );
}
