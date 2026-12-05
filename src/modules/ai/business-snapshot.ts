import { format, startOfDay, startOfMonth, subDays } from "date-fns";
import { es } from "date-fns/locale";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { calcMarginPct, roundMoney, vesToUsd } from "@/lib/currency";
import type { AppContext } from "@/types/domain";

export interface BusinessAiSnapshot {
  generatedAt: string;
  business: {
    name: string;
    activeBranch: string;
    totalBranches: number;
    isDemo: boolean;
    exchangeRateVesPerUsd: number;
    exchangeRateSource: string;
  };
  accessScope: {
    role: string;
    canViewFinance: boolean;
    canViewInventory: boolean;
  };
  salesSummary: {
    todayUsd: number;
    todayOrders: number;
    todayUnits: number;
    last7DaysUsd: number;
    last7DaysGrossProfitUsd: number;
    last7DaysOrders: number;
    monthToDateUsd: number;
    monthToDateGrossProfitUsd: number;
    monthToDateOrders: number;
    avgTicket30dUsd: number;
    byWeekday60d: { weekday: string; salesUsd: number; orders: number }[];
    byBranch30d: { branch: string; salesUsd: number; grossProfitUsd: number; orders: number }[];
    byChannel30d: { channel: string; salesUsd: number; commissionUsd: number; orders: number }[];
  };
  productsAndCombos: {
    name: string;
    type: string;
    salePriceUsd: number;
    costUsd: number;
    unitProfitUsd: number;
    marginPct: number;
    unitsSold30d: number;
    revenue30dUsd: number;
    profit30dUsd: number;
  }[];
  inventory?: {
    totalValuationUsd: number;
    lowStockCount: number;
    items: {
      name: string;
      type: "ingredient" | "product";
      stock: number;
      minStock: number;
      unit: string;
      purchaseUnit: string;
      conversionFactor: number;
      avgUnitCostUsd: number;
      consumedLast30d: number;
      estimatedDaysLeft: number | null;
      status: "out" | "low" | "ok";
    }[];
  };
  finance?: {
    totalLiquidityUsd: number;
    cashOnlyUsd: number;
    accounts: { name: string; currency: string; balance: number; usdEquivalent: number }[];
    expensesLast30dUsd: number;
    expensesPrev30dUsd: number;
    expensesByCategory30d: { category: string; type: string; totalUsd: number }[];
    estimatedMonthlyBreakEvenUsd: number;
    operatingResultMonthUsd: number;
  };
}

const WEEKDAY_NAMES = [
  "Domingo",
  "Lunes",
  "Martes",
  "Miércoles",
  "Jueves",
  "Viernes",
  "Sábado",
];

export async function buildBusinessAiSnapshot(
  ctx: AppContext
): Promise<BusinessAiSnapshot> {
  const supabase = await createServerSupabaseClient();
  const now = new Date();
  const todayStart = startOfDay(now);
  const weekStart = subDays(todayStart, 6);
  const monthStart = startOfMonth(now);
  const days30Start = subDays(todayStart, 29);
  const days60Start = subDays(todayStart, 59);

  const isAdminLike = ["superadmin", "admin", "manager"].includes(ctx.roleCode);
  const canViewFinance = isAdminLike || ctx.permissions.includes("finance.view");
  const canViewInventory = isAdminLike || ctx.permissions.includes("inventory.view");

  const [salesRes, productsRes, invRes, movRes, accRes, expRes] = await Promise.all([
    supabase
      .from("sales")
      .select(
        "id, branch_id, total_usd, subtotal_usd, discount_usd, channel_commission_usd, total_cost_usd, gross_profit_usd, created_at, branch:branches(name), channel:sales_channels(name), sale_items(product_id, product_name_snapshot, quantity, line_total_usd, unit_cost_usd_snapshot)"
      )
      .eq("business_id", ctx.business.id)
      .eq("status", "completed")
      .gte("created_at", days60Start.toISOString()),
    supabase
      .from("products")
      .select("id, name, product_type, sale_price_usd, calculated_cost_usd, manual_cost_usd")
      .eq("business_id", ctx.business.id)
      .eq("is_active", true),
    canViewInventory
      ? supabase
          .from("inventories")
          .select(
            "item_type, ingredient_id, product_id, quantity_on_hand, min_stock, avg_unit_cost_usd, ingredient:ingredients(name, conversion_factor, purchase_unit:units_of_measure!ingredients_purchase_unit_id_fkey(abbreviation), consumption_unit:units_of_measure!ingredients_consumption_unit_id_fkey(abbreviation)), product:products(name)"
          )
          .eq("business_id", ctx.business.id)
          .eq("warehouse_id", ctx.warehouse.id)
      : Promise.resolve({ data: [] }),
    canViewInventory
      ? supabase
          .from("inventory_movements")
          .select("item_type, ingredient_id, product_id, quantity_delta")
          .eq("business_id", ctx.business.id)
          .eq("warehouse_id", ctx.warehouse.id)
          .eq("movement_type", "sale_deduction")
          .gte("created_at", days30Start.toISOString())
      : Promise.resolve({ data: [] }),
    canViewFinance
      ? supabase
          .from("financial_accounts")
          .select("name, account_type, currency, current_balance")
          .eq("business_id", ctx.business.id)
          .eq("is_active", true)
      : Promise.resolve({ data: [] }),
    canViewFinance
      ? supabase
          .from("expenses")
          .select("expense_type, amount_usd, incurred_at, category:financial_categories(name)")
          .eq("business_id", ctx.business.id)
          .gte("incurred_at", days60Start.toISOString())
      : Promise.resolve({ data: [] }),
  ]);

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const sales = (salesRes.data ?? []) as any[];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const products = (productsRes.data ?? []) as any[];

  let todayUsd = 0;
  let todayOrders = 0;
  let todayUnits = 0;
  let last7DaysUsd = 0;
  let last7DaysGrossProfitUsd = 0;
  let last7DaysOrders = 0;
  let monthToDateUsd = 0;
  let monthToDateGrossProfitUsd = 0;
  let monthToDateOrders = 0;
  let last30DaysUsd = 0;
  let last30DaysOrders = 0;
  let monthNetRev = 0;
  let monthCogs = 0;
  let monthCommissions = 0;

  const weekdayMap = new Map<number, { salesUsd: number; orders: number }>();
  const branchMap = new Map<string, { salesUsd: number; grossProfitUsd: number; orders: number }>();
  const channelMap = new Map<string, { salesUsd: number; commissionUsd: number; orders: number }>();
  const prodPerf30d = new Map<string, { units: number; revenue: number; profit: number }>();

  for (const s of sales) {
    const dt = new Date(s.created_at);
    const total = Number(s.total_usd ?? 0);
    const profit = Number(s.gross_profit_usd ?? 0);
    const comm = Number(s.channel_commission_usd ?? 0);

    // 60d weekday aggregation
    const dow = dt.getDay();
    const wd = weekdayMap.get(dow) ?? { salesUsd: 0, orders: 0 };
    wd.salesUsd += total;
    wd.orders += 1;
    weekdayMap.set(dow, wd);

    if (dt >= todayStart) {
      todayUsd += total;
      todayOrders += 1;
      for (const it of s.sale_items ?? []) {
        todayUnits += Number(it.quantity ?? 0);
      }
    }
    if (dt >= weekStart) {
      last7DaysUsd += total;
      last7DaysGrossProfitUsd += profit;
      last7DaysOrders += 1;
    }
    if (dt >= monthStart) {
      monthToDateUsd += total;
      monthToDateGrossProfitUsd += profit;
      monthToDateOrders += 1;
      monthNetRev += Number(s.subtotal_usd ?? 0) - Number(s.discount_usd ?? 0);
      monthCogs += Number(s.total_cost_usd ?? 0);
      monthCommissions += comm;
    }
    if (dt >= days30Start) {
      last30DaysUsd += total;
      last30DaysOrders += 1;

      const brName = s.branch?.name ?? ctx.branch.name;
      const bStat = branchMap.get(brName) ?? { salesUsd: 0, grossProfitUsd: 0, orders: 0 };
      bStat.salesUsd += total;
      bStat.grossProfitUsd += profit;
      bStat.orders += 1;
      branchMap.set(brName, bStat);

      const chName = s.channel?.name ?? "Directo";
      const cStat = channelMap.get(chName) ?? { salesUsd: 0, commissionUsd: 0, orders: 0 };
      cStat.salesUsd += total;
      cStat.commissionUsd += comm;
      cStat.orders += 1;
      channelMap.set(chName, cStat);

      for (const it of s.sale_items ?? []) {
        const key = it.product_id || it.product_name_snapshot;
        const cur = prodPerf30d.get(key) ?? { units: 0, revenue: 0, profit: 0 };
        const qty = Number(it.quantity ?? 0);
        const rev = Number(it.line_total_usd ?? 0);
        const cost = Number(it.unit_cost_usd_snapshot ?? 0) * qty;
        cur.units += qty;
        cur.revenue += rev;
        cur.profit += rev - cost;
        prodPerf30d.set(key, cur);
      }
    }
  }

  const productsAndCombos = products
    .map((p) => {
      const price = Number(p.sale_price_usd ?? 0);
      const cost = Number(p.calculated_cost_usd || p.manual_cost_usd || 0);
      const perf = prodPerf30d.get(p.id) ?? prodPerf30d.get(p.name) ?? {
        units: 0,
        revenue: 0,
        profit: 0,
      };
      return {
        name: p.name as string,
        type: p.product_type as string,
        salePriceUsd: roundMoney(price, 2),
        costUsd: roundMoney(cost, 2),
        unitProfitUsd: roundMoney(price - cost, 2),
        marginPct: calcMarginPct(price, cost),
        unitsSold30d: roundMoney(perf.units, 2),
        revenue30dUsd: roundMoney(perf.revenue, 2),
        profit30dUsd: roundMoney(perf.profit, 2),
      };
    })
    .sort((a, b) => b.profit30dUsd - a.profit30dUsd || b.marginPct - a.marginPct)
    .slice(0, 60);

  const snapshot: BusinessAiSnapshot = {
    generatedAt: format(now, "yyyy-MM-dd HH:mm", { locale: es }),
    business: {
      name: ctx.business.name,
      activeBranch: ctx.branch.name,
      totalBranches: ctx.branches.length,
      isDemo: ctx.business.is_demo,
      exchangeRateVesPerUsd: ctx.exchangeRate.rate,
      exchangeRateSource: ctx.exchangeRate.source,
    },
    accessScope: {
      role: ctx.roleName,
      canViewFinance,
      canViewInventory,
    },
    salesSummary: {
      todayUsd: roundMoney(todayUsd, 2),
      todayOrders,
      todayUnits: roundMoney(todayUnits, 2),
      last7DaysUsd: roundMoney(last7DaysUsd, 2),
      last7DaysGrossProfitUsd: roundMoney(last7DaysGrossProfitUsd, 2),
      last7DaysOrders,
      monthToDateUsd: roundMoney(monthToDateUsd, 2),
      monthToDateGrossProfitUsd: roundMoney(monthToDateGrossProfitUsd, 2),
      monthToDateOrders,
      avgTicket30dUsd:
        last30DaysOrders > 0 ? roundMoney(last30DaysUsd / last30DaysOrders, 2) : 0,
      byWeekday60d: Array.from(weekdayMap.entries())
        .map(([dow, v]) => ({
          weekday: WEEKDAY_NAMES[dow],
          salesUsd: roundMoney(v.salesUsd, 2),
          orders: v.orders,
        }))
        .sort((a, b) => b.salesUsd - a.salesUsd),
      byBranch30d: Array.from(branchMap.entries())
        .map(([branch, v]) => ({
          branch,
          salesUsd: roundMoney(v.salesUsd, 2),
          grossProfitUsd: roundMoney(v.grossProfitUsd, 2),
          orders: v.orders,
        }))
        .sort((a, b) => b.salesUsd - a.salesUsd),
      byChannel30d: Array.from(channelMap.entries())
        .map(([channel, v]) => ({
          channel,
          salesUsd: roundMoney(v.salesUsd, 2),
          commissionUsd: roundMoney(v.commissionUsd, 2),
          orders: v.orders,
        }))
        .sort((a, b) => b.salesUsd - a.salesUsd),
    },
    productsAndCombos,
  };

  if (canViewInventory) {
    const consumption30d = new Map<string, number>();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    for (const m of (movRes.data ?? []) as any[]) {
      const id = m.item_type === "ingredient" ? m.ingredient_id : m.product_id;
      if (!id) continue;
      consumption30d.set(
        `${m.item_type}:${id}`,
        (consumption30d.get(`${m.item_type}:${id}`) ?? 0) + Math.abs(Number(m.quantity_delta ?? 0))
      );
    }

    let totalValuationUsd = 0;
    let lowStockCount = 0;

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const items = ((invRes.data ?? []) as any[]).map((row) => {
      const isIng = row.item_type === "ingredient";
      const id = isIng ? row.ingredient_id : row.product_id;
      const stock = Number(row.quantity_on_hand ?? 0);
      const minStock = Number(row.min_stock ?? 0);
      const avgCost = Number(row.avg_unit_cost_usd ?? 0);
      const consumed30d = consumption30d.get(`${row.item_type}:${id}`) ?? 0;
      const dailyRate = consumed30d / 30;
      const estimatedDaysLeft =
        dailyRate > 0 ? roundMoney(Math.max(stock, 0) / dailyRate, 1) : null;

      totalValuationUsd += Math.max(stock, 0) * avgCost;
      const status: "out" | "low" | "ok" =
        stock <= 0 ? "out" : minStock > 0 && stock <= minStock ? "low" : "ok";
      if (status !== "ok") lowStockCount += 1;

      return {
        name: isIng ? row.ingredient?.name ?? "Insumo" : row.product?.name ?? "Producto",
        type: row.item_type as "ingredient" | "product",
        stock: roundMoney(stock, 2),
        minStock: roundMoney(minStock, 2),
        unit: isIng ? row.ingredient?.consumption_unit?.abbreviation ?? "un" : "un",
        purchaseUnit: isIng ? row.ingredient?.purchase_unit?.abbreviation ?? "un" : "un",
        conversionFactor: isIng ? Number(row.ingredient?.conversion_factor ?? 1) : 1,
        avgUnitCostUsd: Number(avgCost.toFixed(5)),
        consumedLast30d: roundMoney(consumed30d, 2),
        estimatedDaysLeft,
        status,
      };
    });

    snapshot.inventory = {
      totalValuationUsd: roundMoney(totalValuationUsd, 2),
      lowStockCount,
      items: items.sort((a, b) => {
        const rank = { out: 0, low: 1, ok: 2 };
        return rank[a.status] - rank[b.status];
      }),
    };
  }

  if (canViewFinance) {
    let totalLiquidityUsd = 0;
    let cashOnlyUsd = 0;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const accounts = ((accRes.data ?? []) as any[]).map((a) => {
      const bal = Number(a.current_balance ?? 0);
      const usdEq = a.currency === "USD" ? bal : vesToUsd(bal, ctx.exchangeRate.rate);
      totalLiquidityUsd += usdEq;
      if (a.account_type === "cash_usd" || a.account_type === "cash_ves") {
        cashOnlyUsd += usdEq;
      }
      return {
        name: a.name as string,
        currency: a.currency as string,
        balance: roundMoney(bal, 2),
        usdEquivalent: roundMoney(usdEq, 2),
      };
    });

    let expensesLast30dUsd = 0;
    let expensesPrev30dUsd = 0;
    let monthFixedAndOpUsd = 0;
    let monthVarUsd = 0;
    const expCatMap = new Map<string, { type: string; totalUsd: number }>();

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    for (const e of (expRes.data ?? []) as any[]) {
      const dt = new Date(e.incurred_at);
      const amt = Number(e.amount_usd ?? 0);
      if (dt >= days30Start) {
        expensesLast30dUsd += amt;
        const cat = e.category?.name ?? e.expense_type ?? "General";
        const cur = expCatMap.get(cat) ?? { type: e.expense_type, totalUsd: 0 };
        cur.totalUsd += amt;
        expCatMap.set(cat, cur);
      } else {
        expensesPrev30dUsd += amt;
      }

      if (dt >= monthStart) {
        if (e.expense_type === "variable") monthVarUsd += amt;
        else monthFixedAndOpUsd += amt;
      }
    }

    const contribRatio =
      monthNetRev > 0
        ? Math.max((monthNetRev - monthCogs - monthCommissions - monthVarUsd) / monthNetRev, 0)
        : 0;
    const breakEven = contribRatio > 0 ? monthFixedAndOpUsd / contribRatio : 0;

    snapshot.finance = {
      totalLiquidityUsd: roundMoney(totalLiquidityUsd, 2),
      cashOnlyUsd: roundMoney(cashOnlyUsd, 2),
      accounts,
      expensesLast30dUsd: roundMoney(expensesLast30dUsd, 2),
      expensesPrev30dUsd: roundMoney(expensesPrev30dUsd, 2),
      expensesByCategory30d: Array.from(expCatMap.entries())
        .map(([category, v]) => ({
          category,
          type: v.type,
          totalUsd: roundMoney(v.totalUsd, 2),
        }))
        .sort((a, b) => b.totalUsd - a.totalUsd),
      estimatedMonthlyBreakEvenUsd: roundMoney(breakEven, 2),
      operatingResultMonthUsd: roundMoney(
        monthToDateGrossProfitUsd - (monthFixedAndOpUsd + monthVarUsd),
        2
      ),
    };
  }

  return snapshot;
}
