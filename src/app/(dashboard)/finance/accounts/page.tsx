import { getAppContext } from "@/lib/auth/context";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import {
  AccountsView,
  type CashRegisterRow,
  type FinancialAccountRow,
} from "@/modules/cash/accounts-view";
import type { CashSession } from "@/types/domain";

export const dynamic = "force-dynamic";

export default async function AccountsPage() {
  const ctx = await getAppContext();
  const supabase = await createServerSupabaseClient();

  const [accRes, regRes, sessRes] = await Promise.all([
    supabase
      .from("financial_accounts")
      .select("id, name, account_type, currency, current_balance, bank_name, account_identifier")
      .eq("business_id", ctx.business.id)
      .eq("is_active", true)
      .order("currency", { ascending: true })
      .order("name", { ascending: true }),
    supabase
      .from("cash_registers")
      .select("id, name")
      .eq("branch_id", ctx.branch.id)
      .eq("is_active", true),
    supabase
      .from("cash_sessions")
      .select("*")
      .eq("branch_id", ctx.branch.id)
      .order("opened_at", { ascending: false })
      .limit(20),
  ]);

  return (
    <AccountsView
      businessId={ctx.business.id}
      branchId={ctx.branch.id}
      exchangeRate={ctx.exchangeRate.rate}
      accounts={(accRes.data ?? []) as FinancialAccountRow[]}
      registers={(regRes.data ?? []) as CashRegisterRow[]}
      openSession={ctx.openCashSession}
      recentSessions={(sessRes.data ?? []) as CashSession[]}
    />
  );
}
