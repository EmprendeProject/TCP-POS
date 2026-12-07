"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getAppContext } from "@/lib/context";
import { round2, startOfDay } from "@/lib/format";
import { hasPermission } from "@/lib/permissions";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { IVA_RATE } from "./cart";

const saleSchema = z.object({
  idempotencyKey: z.string().uuid(),
  channelId: z.string().uuid().nullable(),
  discountUsd: z.number().min(0),
  includeIva: z.boolean().default(false),
  items: z
    .array(z.object({ productId: z.string().uuid(), quantity: z.number().positive() }))
    .min(1, "El ticket está vacío."),
  payments: z
    .array(
      z.object({
        methodId: z.string().uuid(),
        amount: z.number().positive(),
        reference: z.string().trim().max(80).optional(),
      })
    )
    .min(1, "Agrega al menos un pago."),
});

export type SaleInput = z.infer<typeof saleSchema>;
export type SaleResult = {
  error?: string;
  sale?: { number: string; totalUsd: number; totalVes: number; taxUsd: number };
};

export async function createSaleAction(input: SaleInput): Promise<SaleResult> {
  const parsed = saleSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.errors[0]?.message ?? "Datos de venta inválidos." };

  const ctx = await getAppContext();
  if (!hasPermission(ctx.permissions, "pos.sell")) return { error: "No tienes permiso para registrar ventas." };
  if (parsed.data.discountUsd > 0 && !hasPermission(ctx.permissions, "pos.discount")) {
    return { error: "No tienes permiso para aplicar descuentos." };
  }
  if (!ctx.openSession) return { error: "La caja está cerrada. Ábrela para poder cobrar." };
  if (!ctx.warehouseId) return { error: "Tu sucursal no tiene un almacén configurado." };

  const d = parsed.data;
  const supabase = await createServerSupabaseClient();

  let taxUsd = 0;
  if (d.includeIva) {
    const productIds = [...new Set(d.items.map((i) => i.productId))];
    const { data: prodRows } = await supabase
      .from("products")
      .select("id, sale_price_usd")
      .eq("business_id", ctx.businessId)
      .in("id", productIds);
    const priceById = new Map((prodRows ?? []).map((p) => [p.id, Number(p.sale_price_usd)]));
    const subtotal = round2(
      d.items.reduce((sum, item) => sum + round2((priceById.get(item.productId) ?? 0) * item.quantity), 0)
    );
    const base = round2(Math.max(subtotal - d.discountUsd, 0));
    taxUsd = round2(base * IVA_RATE);
  }

  const { data, error } = await supabase.rpc("process_pos_sale", {
    p_business_id: ctx.businessId,
    p_branch_id: ctx.branchId,
    p_warehouse_id: ctx.warehouseId,
    p_cash_session_id: ctx.openSession.id,
    p_channel_id: d.channelId,
    p_customer_id: null,
    p_order_type: "takeaway",
    p_idempotency_key: d.idempotencyKey,
    p_discount_usd: d.discountUsd,
    // Guardamos el IVA 16% en p_delivery_fee_usd para sumarlo al total cobrado sin inflar la ganancia bruta.
    p_delivery_fee_usd: taxUsd,
    p_notes: d.includeIva && taxUsd > 0 ? "IVA 16%" : null,
    p_status: "completed",
    p_items: d.items.map((i) => ({ product_id: i.productId, quantity: i.quantity })),
    p_payments: d.payments.map((p) => ({
      payment_method_id: p.methodId,
      amount_original: p.amount,
      reference_code: p.reference || null,
    })),
  });

  if (error) return { error: error.message };

  revalidatePath("/", "layout");

  const sale = data as { sale_number: string; total_usd: number; total_ves: number };
  return {
    sale: {
      number: sale.sale_number,
      totalUsd: Number(sale.total_usd),
      totalVes: Number(sale.total_ves),
      taxUsd,
    },
  };
}

const historySchema = z.object({
  range: z.enum(["today", "yesterday", "7d", "30d", "all"]).default("today"),
  onlyMine: z.boolean().default(false),
});

export type SalesRange = z.infer<typeof historySchema>["range"];

export type SaleHistoryItem = {
  id: string;
  name: string;
  quantity: number;
  unitPriceUsd: number;
  lineTotalUsd: number;
};

export type SaleHistoryPayment = {
  id: string;
  methodId: string;
  methodName: string;
  currency: "USD" | "VES";
  amountOriginal: number;
  amountUsd: number;
  reference: string | null;
};

export type SaleHistoryEntry = {
  id: string;
  number: string;
  createdAt: string;
  status: string;
  subtotalUsd: number;
  discountUsd: number;
  taxUsd: number;
  totalUsd: number;
  totalVes: number;
  rateUsed: number;
  sellerName: string | null;
  isMine: boolean;
  items: SaleHistoryItem[];
  payments: SaleHistoryPayment[];
};

type SaleHistoryRow = {
  id: string;
  sale_number: string;
  created_at: string;
  status: string;
  subtotal_usd: number;
  discount_usd: number;
  delivery_fee_usd: number;
  notes: string | null;
  total_usd: number;
  total_ves: number;
  exchange_rate_used: number;
  seller_user_id: string | null;
  employees: { full_name: string } | null;
  sale_items: Array<{
    id: string;
    product_name_snapshot: string;
    quantity: number;
    unit_price_usd: number;
    line_total_usd: number;
  }> | null;
  payments: Array<{
    id: string;
    payment_method_id: string;
    currency: "USD" | "VES";
    amount_original: number;
    amount_usd_equivalent: number;
    reference_code: string | null;
    payment_methods: { id: string; name: string } | null;
  }> | null;
};

export async function getSalesHistoryAction(input?: {
  range?: SalesRange;
  onlyMine?: boolean;
}): Promise<{ error?: string; sales?: SaleHistoryEntry[] }> {
  const parsed = historySchema.safeParse(input ?? {});
  if (!parsed.success) return { error: "Filtros de historial inválidos." };

  const { range, onlyMine } = parsed.data;
  const ctx = await getAppContext();
  if (!hasPermission(ctx.permissions, "pos.sell")) return { error: "No tienes permiso para consultar el historial de ventas." };
  const supabase = await createServerSupabaseClient();

  let query = supabase
    .from("sales")
    .select(
      "id, sale_number, created_at, status, subtotal_usd, discount_usd, delivery_fee_usd, notes, total_usd, total_ves, exchange_rate_used, seller_user_id, employees(full_name), sale_items(id, product_name_snapshot, quantity, unit_price_usd, line_total_usd), payments(id, payment_method_id, currency, amount_original, amount_usd_equivalent, reference_code, payment_methods(id, name))"
    )
    .eq("business_id", ctx.businessId)
    .eq("branch_id", ctx.branchId)
    .order("created_at", { ascending: false })
    .limit(120);

  if (range === "today") {
    query = query.gte("created_at", startOfDay(0).toISOString());
  } else if (range === "yesterday") {
    query = query.gte("created_at", startOfDay(1).toISOString()).lt("created_at", startOfDay(0).toISOString());
  } else if (range === "7d") {
    query = query.gte("created_at", startOfDay(6).toISOString());
  } else if (range === "30d") {
    query = query.gte("created_at", startOfDay(29).toISOString());
  }

  if (onlyMine) {
    query = query.eq("seller_user_id", ctx.userId);
  }

  const { data, error } = await query;
  if (error) return { error: error.message };

  const sales: SaleHistoryEntry[] = ((data ?? []) as unknown as SaleHistoryRow[]).map((s) => ({
    id: s.id,
    number: s.sale_number,
    createdAt: s.created_at,
    status: s.status,
    subtotalUsd: Number(s.subtotal_usd),
    discountUsd: Number(s.discount_usd),
    taxUsd: s.notes?.includes("IVA 16%") ? Number(s.delivery_fee_usd) : 0,
    totalUsd: Number(s.total_usd),
    totalVes: Number(s.total_ves),
    rateUsed: Number(s.exchange_rate_used),
    sellerName: s.employees?.full_name ?? null,
    isMine: s.seller_user_id === ctx.userId,
    items: (s.sale_items ?? []).map((item) => ({
      id: item.id,
      name: item.product_name_snapshot,
      quantity: Number(item.quantity),
      unitPriceUsd: Number(item.unit_price_usd),
      lineTotalUsd: Number(item.line_total_usd),
    })),
    payments: (s.payments ?? []).map((pay) => ({
      id: pay.id,
      methodId: pay.payment_method_id,
      methodName: pay.payment_methods?.name ?? "Otro",
      currency: pay.currency,
      amountOriginal: Number(pay.amount_original),
      amountUsd: Number(pay.amount_usd_equivalent),
      reference: pay.reference_code,
    })),
  }));

  return { sales };
}
