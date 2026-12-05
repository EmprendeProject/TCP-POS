"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createServerSupabaseClient } from "@/lib/supabase/server";

const posSaleSchema = z.object({
  businessId: z.string().uuid(),
  branchId: z.string().uuid(),
  warehouseId: z.string().uuid(),
  cashSessionId: z.string().uuid().nullable(),
  channelId: z.string().uuid().nullable(),
  customerId: z.string().uuid().nullable(),
  orderType: z.enum([
    "dine_in",
    "takeaway",
    "own_delivery",
    "whatsapp",
    "yummy",
    "web",
    "other",
  ]),
  idempotencyKey: z.string().uuid(),
  discountUsd: z.coerce.number().min(0).default(0),
  deliveryFeeUsd: z.coerce.number().min(0).default(0),
  notes: z.string().max(400).optional(),
  status: z.enum(["completed", "pending"]).default("completed"),
  items: z
    .array(
      z.object({
        product_id: z.string().uuid(),
        quantity: z.coerce.number().positive(),
        unit_price_usd: z.coerce.number().min(0).optional(),
        notes: z.string().max(200).optional(),
        addons: z
          .array(
            z.object({
              addon_id: z.string().uuid(),
              name: z.string(),
              price_usd: z.coerce.number().min(0),
              quantity: z.coerce.number().positive().default(1),
            })
          )
          .default([]),
      })
    )
    .min(1, "Agrega al menos un producto al carrito"),
  payments: z
    .array(
      z.object({
        payment_method_id: z.string().uuid(),
        financial_account_id: z.string().uuid().nullable().optional(),
        amount_original: z.coerce.number().positive(),
        reference_code: z.string().max(80).optional(),
      })
    )
    .default([]),
});

export async function processPosSaleAction(input: z.infer<typeof posSaleSchema>) {
  const parsed = posSaleSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.errors[0]?.message ?? "Datos de venta inválidos" };
  }

  const supabase = await createServerSupabaseClient();
  const d = parsed.data;

  const { data, error } = await supabase.rpc("process_pos_sale", {
    p_business_id: d.businessId,
    p_branch_id: d.branchId,
    p_warehouse_id: d.warehouseId,
    p_cash_session_id: d.cashSessionId,
    p_channel_id: d.channelId,
    p_customer_id: d.customerId,
    p_order_type: d.orderType,
    p_idempotency_key: d.idempotencyKey,
    p_discount_usd: d.discountUsd,
    p_delivery_fee_usd: d.deliveryFeeUsd,
    p_notes: d.notes?.trim() || null,
    p_status: d.status,
    p_items: d.items,
    p_payments: d.payments,
  });

  if (error) {
    return { error: error.message };
  }

  revalidatePath("/pos");
  revalidatePath("/orders");
  revalidatePath("/kitchen");
  revalidatePath("/inventory");
  revalidatePath("/finance");
  revalidatePath("/finance/accounts");
  revalidatePath("/");

  return {
    success: true,
    sale: data as {
      sale_id: string;
      sale_number: string;
      order_id: string;
      order_number: string;
      total_usd: number;
      total_ves: number;
      exchange_rate_used: number;
      idempotent_replay?: boolean;
    },
  };
}

export async function cancelSaleAction(input: {
  saleId: string;
  reason: string;
  restoreInventory: boolean;
}) {
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase.rpc("cancel_sale_atomic", {
    p_sale_id: input.saleId,
    p_reason: input.reason,
    p_restore_inventory: input.restoreInventory,
  });

  if (error) return { error: error.message };

  revalidatePath("/orders");
  revalidatePath("/kitchen");
  revalidatePath("/inventory");
  revalidatePath("/finance/accounts");
  revalidatePath("/");
  return { success: true, data };
}

export async function quickCreateCustomerAction(input: {
  businessId: string;
  fullName: string;
  phone?: string;
  address?: string;
}) {
  if (!input.fullName.trim()) return { error: "Nombre del cliente requerido" };
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase
    .from("customers")
    .insert({
      business_id: input.businessId,
      full_name: input.fullName.trim(),
      phone: input.phone?.trim() || null,
      address: input.address?.trim() || null,
    })
    .select("id, full_name, phone, address")
    .single();

  if (error) return { error: error.message };
  revalidatePath("/pos");
  revalidatePath("/customers");
  return { success: true, customer: data };
}
