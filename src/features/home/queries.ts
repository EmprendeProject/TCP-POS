import type { AppContext } from "@/lib/context";
import { dayKey, startOfDay, weekdayShort } from "@/lib/format";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export type DayPoint = {
  key: string;
  label: string;
  isToday: boolean;
  sales: number;
  profit: number;
};

export type MethodSlice = { name: string; amountUsd: number };

export type RecentSale = {
  id: string;
  number: string;
  createdAt: string;
  totalUsd: number;
  totalVes: number;
  status: string;
  methods: string[];
};

export type LowStockItem = { id: string; name: string; imageUrl: string | null; qty: number; min: number };

export type HomeData = {
  todaySales: number;
  todaySalesVes: number;
  todayProfit: number;
  todayCount: number;
  yesterdaySales: number;
  week: DayPoint[];
  methods: MethodSlice[];
  recent: RecentSale[];
  lowStock: LowStockItem[];
};

type SaleRow = { created_at: string; total_usd: number; total_ves: number; gross_profit_usd: number };
type PaymentRow = { amount_usd_equivalent: number; payment_methods: { name: string } | null };
type RecentRow = {
  id: string;
  sale_number: string;
  created_at: string;
  total_usd: number;
  total_ves: number;
  status: string;
  payments: Array<{ payment_methods: { name: string } | null }> | null;
};
type StockRow = {
  quantity_on_hand: number;
  products: {
    id: string;
    name: string;
    image_url: string | null;
    min_stock: number;
    product_type: string;
    track_inventory: boolean;
    has_recipe: boolean;
  } | null;
};

export async function getHomeData(ctx: AppContext): Promise<HomeData> {
  const supabase = await createServerSupabaseClient();
  const weekStart = startOfDay(6);
  const todayStart = startOfDay(0);

  const [salesRes, paymentsRes, recentRes, stockRes] = await Promise.all([
    supabase
      .from("sales")
      .select("created_at, total_usd, total_ves, gross_profit_usd")
      .eq("business_id", ctx.businessId)
      .eq("branch_id", ctx.branchId)
      .eq("status", "completed")
      .gte("created_at", weekStart.toISOString()),
    supabase
      .from("payments")
      .select("amount_usd_equivalent, payment_methods(name), sales!inner(status)")
      .eq("business_id", ctx.businessId)
      .eq("branch_id", ctx.branchId)
      .eq("sales.status", "completed")
      .gte("paid_at", todayStart.toISOString()),
    supabase
      .from("sales")
      .select("id, sale_number, created_at, total_usd, total_ves, status, payments(payment_methods(name))")
      .eq("business_id", ctx.businessId)
      .eq("branch_id", ctx.branchId)
      .order("created_at", { ascending: false })
      .limit(6),
    ctx.warehouseId
      ? supabase
          .from("inventories")
          .select("quantity_on_hand, products!inner(id, name, image_url, min_stock, product_type, track_inventory, has_recipe)")
          .eq("warehouse_id", ctx.warehouseId)
          .eq("item_type", "product")
          .eq("products.is_active", true)
      : Promise.resolve({ data: [] as StockRow[] }),
  ]);

  // Serie de 7 días (zona horaria del negocio)
  const todayKey = dayKey(todayStart);
  const yesterdayKey = dayKey(startOfDay(1));
  const week: DayPoint[] = Array.from({ length: 7 }, (_, i) => {
    const date = startOfDay(6 - i);
    const key = dayKey(date);
    return { key, label: key === todayKey ? "Hoy" : weekdayShort(date), isToday: key === todayKey, sales: 0, profit: 0 };
  });
  const byKey = new Map(week.map((d) => [d.key, d]));

  let todaySalesVes = 0;
  let todayCount = 0;
  for (const s of (salesRes.data ?? []) as SaleRow[]) {
    const key = dayKey(new Date(s.created_at));
    const point = byKey.get(key);
    if (!point) continue;
    point.sales += Number(s.total_usd);
    point.profit += Math.max(Number(s.gross_profit_usd), 0);
    if (key === todayKey) {
      todaySalesVes += Number(s.total_ves);
      todayCount += 1;
    }
  }

  // Cobros de hoy por método
  const methodTotals = new Map<string, number>();
  for (const p of (paymentsRes.data ?? []) as unknown as PaymentRow[]) {
    const name = p.payment_methods?.name ?? "Otro";
    methodTotals.set(name, (methodTotals.get(name) ?? 0) + Number(p.amount_usd_equivalent));
  }
  const methods = [...methodTotals.entries()]
    .map(([name, amountUsd]) => ({ name, amountUsd }))
    .sort((a, b) => b.amountUsd - a.amountUsd);

  const recent: RecentSale[] = ((recentRes.data ?? []) as unknown as RecentRow[]).map((s) => ({
    id: s.id,
    number: s.sale_number,
    createdAt: s.created_at,
    totalUsd: Number(s.total_usd),
    totalVes: Number(s.total_ves),
    status: s.status,
    methods: [...new Set((s.payments ?? []).map((p) => p.payment_methods?.name).filter((n): n is string => !!n))],
  }));

  const lowStock: LowStockItem[] = ((stockRes.data ?? []) as unknown as StockRow[])
    .filter((r) => r.products && r.products.product_type !== "combo" && r.products.track_inventory && !r.products.has_recipe)
    .map((r) => ({
      id: r.products!.id,
      name: r.products!.name,
      imageUrl: r.products!.image_url,
      qty: Number(r.quantity_on_hand),
      min: Number(r.products!.min_stock),
    }))
    .filter((r) => r.qty <= 0 || (r.min > 0 && r.qty <= r.min))
    .sort((a, b) => a.qty - b.qty)
    .slice(0, 5);

  const today = byKey.get(todayKey)!;
  return {
    todaySales: today.sales,
    todaySalesVes,
    todayProfit: today.profit,
    todayCount,
    yesterdaySales: byKey.get(yesterdayKey)?.sales ?? 0,
    week,
    methods,
    recent,
    lowStock,
  };
}
