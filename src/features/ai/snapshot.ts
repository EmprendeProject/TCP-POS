import type { AppContext } from "@/lib/context";
import { dayKey, round2, startOfDay } from "@/lib/format";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export type BusinessAiSnapshot = {
  generatedAt: string;
  business: {
    name: string;
    branch: string;
    exchangeRateBsPerUsd: number;
    autoRate: { enabled: boolean; source: string; intervalMinutes: number };
    cashRegisterOpen: boolean;
    cashOpenedAt: string | null;
  };
  sales: {
    today: { count: number; totalUsd: number; totalVes: number; grossProfitUsd: number; avgTicketUsd: number };
    yesterday: { count: number; totalUsd: number; grossProfitUsd: number };
    last7Days: {
      totalUsd: number;
      grossProfitUsd: number;
      count: number;
      byDay: Array<{ date: string; totalUsd: number; grossProfitUsd: number; count: number }>;
    };
    last30Days: { totalUsd: number; grossProfitUsd: number; count: number };
    paymentMethodsLast7Days: Array<{ name: string; currency: string; amountOriginal: number; amountUsd: number; count: number }>;
    topProductsLast30Days: Array<{ name: string; unitsSold: number; revenueUsd: number; estimatedProfitUsd: number }>;
  };
  inventory: {
    activeProducts: number;
    totalCostValueUsd: number;
    outOfStockCount: number;
    lowStockCount: number;
    outOfStock: Array<{ name: string; category: string | null; priceUsd: number; costUsd: number; minStock: number }>;
    lowStock: Array<{ name: string; category: string | null; qty: number; minStock: number; priceUsd: number; costUsd: number }>;
  };
  team: {
    activeMembers: number;
    pausedMembers: number;
  };
};

type SaleRow = {
  id: string;
  created_at: string;
  total_usd: number;
  total_ves: number;
  gross_profit_usd: number;
};

type SaleItemRow = {
  product_name_snapshot: string;
  quantity: number;
  line_total_usd: number;
  unit_cost_usd_snapshot: number;
  sales: { status: string; created_at: string } | null;
};

type PaymentRow = {
  amount_original: number;
  amount_usd_equivalent: number;
  currency: string;
  payment_methods: { name: string } | null;
};

type ProductRow = {
  id: string;
  name: string;
  sale_price_usd: number;
  manual_cost_usd: number;
  calculated_cost_usd: number;
  min_stock: number;
  product_type: string;
  track_inventory: boolean;
  has_recipe: boolean;
  categories: { name: string } | null;
};

export async function buildBusinessAiSnapshot(ctx: AppContext): Promise<BusinessAiSnapshot> {
  const supabase = await createServerSupabaseClient();
  const todayStart = startOfDay(0);
  const weekStart = startOfDay(6);
  const monthStart = startOfDay(29);

  const [salesRes, itemsRes, paymentsRes, productsRes, stockRes, teamRes] = await Promise.all([
    supabase
      .from("sales")
      .select("id, created_at, total_usd, total_ves, gross_profit_usd")
      .eq("business_id", ctx.businessId)
      .eq("branch_id", ctx.branchId)
      .eq("status", "completed")
      .gte("created_at", monthStart.toISOString()),
    supabase
      .from("sale_items")
      .select("product_name_snapshot, quantity, line_total_usd, unit_cost_usd_snapshot, sales!inner(status, created_at, branch_id)")
      .eq("business_id", ctx.businessId)
      .eq("sales.branch_id", ctx.branchId)
      .eq("sales.status", "completed")
      .gte("sales.created_at", monthStart.toISOString()),
    supabase
      .from("payments")
      .select("amount_original, amount_usd_equivalent, currency, payment_methods(name), sales!inner(status)")
      .eq("business_id", ctx.businessId)
      .eq("branch_id", ctx.branchId)
      .eq("sales.status", "completed")
      .gte("paid_at", weekStart.toISOString()),
    supabase
      .from("products")
      .select("id, name, sale_price_usd, manual_cost_usd, calculated_cost_usd, min_stock, product_type, track_inventory, has_recipe, categories(name)")
      .eq("business_id", ctx.businessId)
      .eq("is_active", true)
      .neq("product_type", "addon"),
    ctx.warehouseId
      ? supabase
          .from("inventories")
          .select("product_id, quantity_on_hand")
          .eq("warehouse_id", ctx.warehouseId)
          .eq("item_type", "product")
      : Promise.resolve({ data: [] as Array<{ product_id: string; quantity_on_hand: number }> }),
    supabase.from("employees").select("status").eq("business_id", ctx.businessId),
  ]);

  const todayKey = dayKey(todayStart);
  const yesterdayKey = dayKey(startOfDay(1));

  const dayMap = new Map<string, { date: string; totalUsd: number; grossProfitUsd: number; count: number }>();
  for (let i = 6; i >= 0; i--) {
    const k = dayKey(startOfDay(i));
    dayMap.set(k, { date: k, totalUsd: 0, grossProfitUsd: 0, count: 0 });
  }

  let todayUsd = 0;
  let todayVes = 0;
  let todayProfit = 0;
  let todayCount = 0;
  let yesterdayUsd = 0;
  let yesterdayProfit = 0;
  let yesterdayCount = 0;
  let monthUsd = 0;
  let monthProfit = 0;
  let monthCount = 0;

  for (const s of (salesRes.data ?? []) as SaleRow[]) {
    const usd = Number(s.total_usd);
    const ves = Number(s.total_ves);
    const profit = Number(s.gross_profit_usd);
    const k = dayKey(new Date(s.created_at));

    monthUsd += usd;
    monthProfit += profit;
    monthCount += 1;

    const bucket = dayMap.get(k);
    if (bucket) {
      bucket.totalUsd = round2(bucket.totalUsd + usd);
      bucket.grossProfitUsd = round2(bucket.grossProfitUsd + profit);
      bucket.count += 1;
    }
    if (k === todayKey) {
      todayUsd += usd;
      todayVes += ves;
      todayProfit += profit;
      todayCount += 1;
    } else if (k === yesterdayKey) {
      yesterdayUsd += usd;
      yesterdayProfit += profit;
      yesterdayCount += 1;
    }
  }

  const byDay = [...dayMap.values()];
  const weekUsd = round2(byDay.reduce((sum, d) => sum + d.totalUsd, 0));
  const weekProfit = round2(byDay.reduce((sum, d) => sum + d.grossProfitUsd, 0));
  const weekCount = byDay.reduce((sum, d) => sum + d.count, 0);

  // Métodos de pago (7 días)
  const methodAgg = new Map<string, { name: string; currency: string; amountOriginal: number; amountUsd: number; count: number }>();
  for (const p of (paymentsRes.data ?? []) as unknown as PaymentRow[]) {
    const name = p.payment_methods?.name ?? "Otro";
    const key = `${name}:${p.currency}`;
    const cur = methodAgg.get(key) ?? { name, currency: p.currency, amountOriginal: 0, amountUsd: 0, count: 0 };
    cur.amountOriginal = round2(cur.amountOriginal + Number(p.amount_original));
    cur.amountUsd = round2(cur.amountUsd + Number(p.amount_usd_equivalent));
    cur.count += 1;
    methodAgg.set(key, cur);
  }
  const paymentMethodsLast7Days = [...methodAgg.values()].sort((a, b) => b.amountUsd - a.amountUsd);

  // Top productos (30 días)
  const productAgg = new Map<string, { name: string; unitsSold: number; revenueUsd: number; estimatedProfitUsd: number }>();
  for (const it of (itemsRes.data ?? []) as unknown as SaleItemRow[]) {
    const qty = Number(it.quantity);
    const rev = Number(it.line_total_usd);
    const cost = Number(it.unit_cost_usd_snapshot) * qty;
    const cur = productAgg.get(it.product_name_snapshot) ?? {
      name: it.product_name_snapshot,
      unitsSold: 0,
      revenueUsd: 0,
      estimatedProfitUsd: 0,
    };
    cur.unitsSold = round2(cur.unitsSold + qty);
    cur.revenueUsd = round2(cur.revenueUsd + rev);
    cur.estimatedProfitUsd = round2(cur.estimatedProfitUsd + (rev - cost));
    productAgg.set(it.product_name_snapshot, cur);
  }
  const topProductsLast30Days = [...productAgg.values()].sort((a, b) => b.revenueUsd - a.revenueUsd).slice(0, 12);

  // Inventario
  const stockById = new Map<string, number>(
    (stockRes.data ?? []).map((r) => [r.product_id as string, Number(r.quantity_on_hand)])
  );
  const products = (productsRes.data ?? []) as unknown as ProductRow[];
  let totalCostValueUsd = 0;
  const outOfStock: BusinessAiSnapshot["inventory"]["outOfStock"] = [];
  const lowStock: BusinessAiSnapshot["inventory"]["lowStock"] = [];

  for (const p of products) {
    if (p.product_type === "combo" || !p.track_inventory || p.has_recipe) continue;
    const qty = stockById.get(p.id) ?? 0;
    const costUsd = Number(p.calculated_cost_usd) || Number(p.manual_cost_usd) || 0;
    const priceUsd = Number(p.sale_price_usd);
    const minStock = Number(p.min_stock);
    if (qty > 0) totalCostValueUsd += qty * costUsd;
    if (qty <= 0) {
      outOfStock.push({ name: p.name, category: p.categories?.name ?? null, priceUsd, costUsd, minStock });
    } else if (minStock > 0 && qty <= minStock) {
      lowStock.push({ name: p.name, category: p.categories?.name ?? null, qty, minStock, priceUsd, costUsd });
    }
  }
  lowStock.sort((a, b) => a.qty - b.qty);

  const empRows = (teamRes.data ?? []) as Array<{ status: string }>;
  const activeMembers = empRows.filter((e) => e.status === "active").length;
  const pausedMembers = empRows.length - activeMembers;

  return {
    generatedAt: new Date().toISOString(),
    business: {
      name: ctx.businessName,
      branch: ctx.branchName,
      exchangeRateBsPerUsd: ctx.rate,
      autoRate: ctx.autoRate,
      cashRegisterOpen: ctx.openSession !== null,
      cashOpenedAt: ctx.openSession?.openedAt ?? null,
    },
    sales: {
      today: {
        count: todayCount,
        totalUsd: round2(todayUsd),
        totalVes: round2(todayVes),
        grossProfitUsd: round2(todayProfit),
        avgTicketUsd: todayCount > 0 ? round2(todayUsd / todayCount) : 0,
      },
      yesterday: {
        count: yesterdayCount,
        totalUsd: round2(yesterdayUsd),
        grossProfitUsd: round2(yesterdayProfit),
      },
      last7Days: {
        totalUsd: weekUsd,
        grossProfitUsd: weekProfit,
        count: weekCount,
        byDay,
      },
      last30Days: {
        totalUsd: round2(monthUsd),
        grossProfitUsd: round2(monthProfit),
        count: monthCount,
      },
      paymentMethodsLast7Days,
      topProductsLast30Days,
    },
    inventory: {
      activeProducts: products.length,
      totalCostValueUsd: round2(totalCostValueUsd),
      outOfStockCount: outOfStock.length,
      lowStockCount: lowStock.length,
      outOfStock: outOfStock.slice(0, 15),
      lowStock: lowStock.slice(0, 15),
    },
    team: { activeMembers, pausedMembers },
  };
}
