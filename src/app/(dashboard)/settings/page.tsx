import { getAppContext } from "@/lib/auth/context";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { SettingsView } from "@/modules/settings/settings-view";
import type { ExchangeRate } from "@/types/domain";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const ctx = await getAppContext();
  const supabase = await createServerSupabaseClient();

  const { data: rates } = await supabase
    .from("exchange_rates")
    .select("*")
    .eq("business_id", ctx.business.id)
    .order("effective_at", { ascending: false })
    .limit(20);

  return (
    <SettingsView
      business={ctx.business}
      branchId={ctx.branch.id}
      warehouseId={ctx.warehouse.id}
      receiptDisclaimer={ctx.receiptDisclaimer}
      rateHistory={(rates ?? []) as ExchangeRate[]}
    />
  );
}
