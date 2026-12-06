"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getAppContext } from "@/lib/context";
import { createServerSupabaseClient } from "@/lib/supabase/server";

const saleSchema = z.object({
  idempotencyKey: z.string().uuid(),
  channelId: z.string().uuid().nullable(),
  discountUsd: z.number().min(0),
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
  sale?: { number: string; totalUsd: number; totalVes: number };
};

export async function createSaleAction(input: SaleInput): Promise<SaleResult> {
  const parsed = saleSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.errors[0]?.message ?? "Datos de venta inválidos." };

  const ctx = await getAppContext();
  if (!ctx.openSession) return { error: "La caja está cerrada. Ábrela para poder cobrar." };
  if (!ctx.warehouseId) return { error: "Tu sucursal no tiene un almacén configurado." };

  const d = parsed.data;
  const supabase = await createServerSupabaseClient();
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
    p_delivery_fee_usd: 0,
    p_notes: null,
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
    sale: { number: sale.sale_number, totalUsd: Number(sale.total_usd), totalVes: Number(sale.total_ves) },
  };
}
