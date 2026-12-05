import { getAppContext } from "@/lib/auth/context";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import {
  MovementsView,
  type FinAccountOpt,
  type FinCategoryOpt,
  type FinMovementItem,
} from "@/modules/cash/movements-view";

export const dynamic = "force-dynamic";

export default async function MovementsPage() {
  const ctx = await getAppContext();
  const supabase = await createServerSupabaseClient();

  const [movRes, catRes, accRes] = await Promise.all([
    supabase
      .from("financial_movements")
      .select(
        "id, movement_type, affects_pnl, currency, amount_original, amount_usd, amount_ves, exchange_rate_used, description, occurred_at, account:financial_accounts(name), category:financial_categories(name, movement_kind)"
      )
      .eq("business_id", ctx.business.id)
      .order("occurred_at", { ascending: false })
      .limit(100),
    supabase
      .from("financial_categories")
      .select("id, code, name, movement_kind, affects_pnl")
      .eq("business_id", ctx.business.id)
      .order("name", { ascending: true }),
    supabase
      .from("financial_accounts")
      .select("id, name, currency")
      .eq("business_id", ctx.business.id)
      .eq("is_active", true)
      .order("name", { ascending: true }),
  ]);

  return (
    <MovementsView
      businessId={ctx.business.id}
      branchId={ctx.branch.id}
      openCashSessionId={ctx.openCashSession?.id ?? null}
      movements={(movRes.data ?? []) as unknown as FinMovementItem[]}
      categories={(catRes.data ?? []) as FinCategoryOpt[]}
      accounts={(accRes.data ?? []) as FinAccountOpt[]}
    />
  );
}
