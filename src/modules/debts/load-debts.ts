import { getAppContext } from "@/lib/auth/context";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import type {
  DebtAccountOpt,
  DebtCustomerOpt,
  DebtRow,
  DebtSupplierOpt,
} from "./debts-view";

export async function loadDebtsPageData() {
  const ctx = await getAppContext();
  const supabase = await createServerSupabaseClient();

  const [debtsRes, custRes, suppRes, accRes] = await Promise.all([
    supabase
      .from("debts")
      .select(
        "id, direction, counterparty_name, customer_id, supplier_id, total_usd, paid_usd, balance_usd, due_date, status, notes, created_at"
      )
      .eq("business_id", ctx.business.id)
      .order("created_at", { ascending: false })
      .limit(250),
    supabase
      .from("customers")
      .select("id, full_name, phone")
      .eq("business_id", ctx.business.id)
      .order("full_name", { ascending: true }),
    supabase
      .from("suppliers")
      .select("id, name, phone")
      .eq("business_id", ctx.business.id)
      .eq("is_active", true)
      .order("name", { ascending: true }),
    supabase
      .from("financial_accounts")
      .select("id, name, currency, current_balance")
      .eq("business_id", ctx.business.id)
      .eq("is_active", true)
      .order("name", { ascending: true }),
  ]);

  const customers: DebtCustomerOpt[] = (custRes.data ?? []).map((c) => ({
    id: c.id,
    name: c.full_name,
    phone: c.phone,
  }));

  const suppliers: DebtSupplierOpt[] = (suppRes.data ?? []).map((s) => ({
    id: s.id,
    name: s.name,
    phone: s.phone,
  }));

  const custPhoneMap = new Map(customers.map((c) => [c.id, c.phone]));
  const suppPhoneMap = new Map(suppliers.map((s) => [s.id, s.phone]));

  const debts: DebtRow[] = (debtsRes.data ?? []).map((d) => ({
    id: d.id,
    direction: d.direction as "receivable" | "payable",
    counterpartyName: d.counterparty_name,
    customerId: d.customer_id,
    supplierId: d.supplier_id,
    phone:
      (d.customer_id ? custPhoneMap.get(d.customer_id) : null) ??
      (d.supplier_id ? suppPhoneMap.get(d.supplier_id) : null) ??
      null,
    totalUsd: Number(d.total_usd ?? 0),
    paidUsd: Number(d.paid_usd ?? 0),
    balanceUsd: Number(d.balance_usd ?? Math.max(Number(d.total_usd) - Number(d.paid_usd), 0)),
    dueDate: d.due_date,
    status: d.status as "open" | "partial" | "paid" | "overdue",
    notes: d.notes,
    createdAt: d.created_at,
  }));

  const accounts: DebtAccountOpt[] = (accRes.data ?? []).map((a) => ({
    id: a.id,
    name: a.name,
    currency: a.currency as "USD" | "VES",
    currentBalance: Number(a.current_balance ?? 0),
  }));

  return {
    businessId: ctx.business.id,
    businessName: ctx.business.name,
    branchId: ctx.branch.id,
    openCashSessionId: ctx.openCashSession?.id ?? null,
    exchangeRate: ctx.exchangeRate.rate,
    debts,
    customers,
    suppliers,
    accounts,
  };
}
