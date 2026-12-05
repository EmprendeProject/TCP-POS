import { format, startOfDay, startOfMonth, subDays } from "date-fns";
import { es } from "date-fns/locale";
import { getAppContext } from "@/lib/auth/context";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { vesToUsd } from "@/lib/currency";
import {
  DashboardView,
  type DashboardMetrics,
} from "@/modules/dashboard/dashboard-view";

export const dynamic = "force-dynamic";

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<{ range?: string; branch?: string; channel?: string }>;
}) {
  const sp = await searchParams;
  const ctx = await getAppContext();
  const supabase = await createServerSupabaseClient();

  const range = sp.range || "7d";
  const branchScope = sp.branch || "current";
  const channelFilter = sp.channel || "all";

  const now = new Date();
  const todayStart = startOfDay(now);
  const yesterdayStart = subDays(todayStart, 1);
  const weekStart = subDays(todayStart, 6);
  const monthStart = startOfMonth(now);

  let periodStart = weekStart;
  let prevStart = subDays(weekStart, 7);
  let prevEnd = weekStart;

  if (range === "today") {
    periodStart = todayStart;
    prevStart = subDays(todayStart, 1);
    prevEnd = todayStart;
  } else if (range === "30d") {
    periodStart = subDays(todayStart, 29);
    prevStart = subDays(periodStart, 30);
    prevEnd = periodStart;
  } else if (range === "month") {
    periodStart = monthStart;
    prevStart = subDays(monthStart, 30);
    prevEnd = monthStart;
  }

  const oldestNeeded = prevStart < monthStart ? prevStart : monthStart;

  const targetBranchId =
    branchScope === "all"
      ? null
      : branchScope === "current"
      ? ctx.branch.id
      : branchScope;

  let salesQuery = supabase
    .from("sales")
    .select(
      "id, branch_id, channel_id, total_usd, total_cost_usd, gross_profit_usd, created_at, branch:branches(name), channel:sales_channels(name), sale_items(product_name_snapshot, quantity, line_total_usd, unit_cost_usd_snapshot), payments(amount_usd_equivalent, payment_method:payment_methods(name))"
    )
    .eq("business_id", ctx.business.id)
    .eq("status", "completed")
    .gte("created_at", oldestNeeded.toISOString());

  if (targetBranchId) salesQuery = salesQuery.eq("branch_id", targetBranchId);
  if (channelFilter !== "all") salesQuery = salesQuery.eq("channel_id", channelFilter);

  let expQuery = supabase
    .from("expenses")
    .select("amount_usd, incurred_at")
    .eq("business_id", ctx.business.id)
    .gte("incurred_at", (periodStart < todayStart ? periodStart : todayStart).toISOString());
  if (targetBranchId) expQuery = expQuery.eq("branch_id", targetBranchId);

  const [salesRes, expRes, accRes, invRes, notifRes, chRes] = await Promise.all([
    salesQuery,
    expQuery,
    supabase
      .from("financial_accounts")
      .select("account_type, currency, current_balance")
      .eq("business_id", ctx.business.id)
      .eq("is_active", true),
    supabase
      .from("inventories")
      .select(
        "quantity_on_hand, min_stock, item_type, ingredient:ingredients(name, consumption_unit:units_of_measure!ingredients_consumption_unit_id_fkey(abbreviation)), product:products(name)"
      )
      .eq("warehouse_id", ctx.warehouse.id),
    supabase
      .from("notifications")
      .select("id, severity, title, message")
      .eq("business_id", ctx.business.id)
      .eq("is_read", false)
      .order("created_at", { ascending: false })
      .limit(5),
    supabase
      .from("sales_channels")
      .select("id, name")
      .eq("business_id", ctx.business.id)
      .eq("is_active", true),
  ]);

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const allSales = (salesRes.data ?? []) as any[];

  let todaySalesUsd = 0;
  let yesterdaySalesUsd = 0;
  let weekSalesUsd = 0;
  let monthSalesUsd = 0;
  let periodSalesUsd = 0;
  let prevPeriodSalesUsd = 0;
  let periodGrossProfitUsd = 0;
  let periodOrdersCount = 0;

  const dailyMap = new Map<string, { label: string; sales: number; profit: number }>();
  const pmMap = new Map<string, number>();
  const chMap = new Map<string, number>();
  const brMap = new Map<string, number>();
  const prodStats = new Map<string, { qty: number; revenue: number; cost: number }>();

  for (const s of allSales) {
    const dt = new Date(s.created_at);
    const total = Number(s.total_usd ?? 0);
    const profit = Number(s.gross_profit_usd ?? 0);

    if (dt >= todayStart) todaySalesUsd += total;
    if (dt >= yesterdayStart && dt < todayStart) yesterdaySalesUsd += total;
    if (dt >= weekStart) weekSalesUsd += total;
    if (dt >= monthStart) monthSalesUsd += total;

    if (dt >= prevStart && dt < prevEnd) {
      prevPeriodSalesUsd += total;
    }

    if (dt >= periodStart) {
      periodSalesUsd += total;
      periodGrossProfitUsd += profit;
      periodOrdersCount += 1;

      const dayKey = format(dt, "yyyy-MM-dd");
      const dayLabel = format(dt, "dd MMM", { locale: es });
      const prevDay = dailyMap.get(dayKey) ?? { label: dayLabel, sales: 0, profit: 0 };
      prevDay.sales = Number((prevDay.sales + total).toFixed(2));
      prevDay.profit = Number((prevDay.profit + profit).toFixed(2));
      dailyMap.set(dayKey, prevDay);

      const chName = s.channel?.name ?? "Directo";
      chMap.set(chName, Number(((chMap.get(chName) ?? 0) + total).toFixed(2)));

      const brName = s.branch?.name ?? ctx.branch.name;
      brMap.set(brName, Number(((brMap.get(brName) ?? 0) + total).toFixed(2)));

      for (const p of s.payments ?? []) {
        const pmName = p.payment_method?.name ?? "Otro";
        pmMap.set(
          pmName,
          Number(((pmMap.get(pmName) ?? 0) + Number(p.amount_usd_equivalent ?? 0)).toFixed(2))
        );
      }

      for (const item of s.sale_items ?? []) {
        const cur = prodStats.get(item.product_name_snapshot) ?? {
          qty: 0,
          revenue: 0,
          cost: 0,
        };
        cur.qty += Number(item.quantity ?? 0);
        cur.revenue += Number(item.line_total_usd ?? 0);
        cur.cost += Number(item.unit_cost_usd_snapshot ?? 0) * Number(item.quantity ?? 0);
        prodStats.set(item.product_name_snapshot, cur);
      }
    }
  }

  let periodExpensesUsd = 0;
  let todayExpensesUsd = 0;
  for (const e of expRes.data ?? []) {
    const amt = Number(e.amount_usd ?? 0);
    const dt = new Date(e.incurred_at);
    if (dt >= periodStart) periodExpensesUsd += amt;
    if (dt >= todayStart) todayExpensesUsd += amt;
  }

  let availableCashUsd = 0;
  let totalLiquidityUsd = 0;
  for (const acc of accRes.data ?? []) {
    const bal = Number(acc.current_balance ?? 0);
    const usdEq =
      acc.currency === "USD" ? bal : vesToUsd(bal, ctx.exchangeRate.rate);
    totalLiquidityUsd += usdEq;
    if (acc.account_type === "cash_usd" || acc.account_type === "cash_ves") {
      availableCashUsd += usdEq;
    }
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const lowStockItems = (invRes.data ?? [])
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    .filter((i: any) => Number(i.min_stock) > 0 && Number(i.quantity_on_hand) <= Number(i.min_stock))
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    .map((i: any) => ({
      name:
        i.item_type === "ingredient"
          ? i.ingredient?.name ?? "Insumo"
          : i.product?.name ?? "Producto",
      balance: Number(i.quantity_on_hand),
      minStock: Number(i.min_stock),
      unit:
        i.item_type === "ingredient"
          ? i.ingredient?.consumption_unit?.abbreviation ?? "un"
          : "un",
    }));

  const prodArr = Array.from(prodStats.entries()).map(([name, st]) => ({
    name,
    qty: st.qty,
    revenueUsd: st.revenue,
    profitUsd: st.revenue - st.cost,
    marginPct: st.revenue > 0 ? Math.round(((st.revenue - st.cost) / st.revenue) * 100) : 0,
  }));

  const metrics: DashboardMetrics = {
    range,
    branchScope,
    channelFilter,
    exchangeRate: ctx.exchangeRate.rate,
    todaySalesUsd,
    yesterdaySalesUsd,
    todayExpensesUsd,
    weekSalesUsd,
    monthSalesUsd,
    periodSalesUsd,
    prevPeriodSalesUsd,
    periodGrossProfitUsd,
    periodExpensesUsd,
    periodOperatingResultUsd: periodGrossProfitUsd - periodExpensesUsd,
    periodOrdersCount,
    avgTicketUsd: periodOrdersCount > 0 ? periodSalesUsd / periodOrdersCount : 0,
    availableCashUsd,
    totalLiquidityUsd,
    dailySeries: Array.from(dailyMap.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([, v]) => v),
    byPaymentMethod: Array.from(pmMap.entries())
      .map(([name, totalUsd]) => ({ name, totalUsd }))
      .sort((a, b) => b.totalUsd - a.totalUsd),
    byChannel: Array.from(chMap.entries())
      .map(([name, totalUsd]) => ({ name, totalUsd }))
      .sort((a, b) => b.totalUsd - a.totalUsd),
    byBranch: Array.from(brMap.entries()).map(([name, totalUsd]) => ({
      name,
      totalUsd,
    })),
    topSelling: [...prodArr].sort((a, b) => b.qty - a.qty).slice(0, 5),
    topProfitable: [...prodArr].sort((a, b) => b.profitUsd - a.profitUsd).slice(0, 5),
    lowStockItems,
    alerts: (notifRes.data ?? []) as DashboardMetrics["alerts"],
    branches: ctx.branches.map((b) => ({ id: b.id, name: b.name })),
    channels: (chRes.data ?? []) as { id: string; name: string }[],
  };

  return <DashboardView data={metrics} />;
}
