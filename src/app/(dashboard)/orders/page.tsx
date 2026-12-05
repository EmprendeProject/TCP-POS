import { getAppContext } from "@/lib/auth/context";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { OrdersView, type SaleOrderRecord } from "@/modules/orders/orders-view";

export const dynamic = "force-dynamic";

export default async function OrdersPage() {
  const ctx = await getAppContext();
  const supabase = await createServerSupabaseClient();

  const { data } = await supabase
    .from("sales")
    .select(
      `
      id, sale_number, order_type, status, exchange_rate_used,
      subtotal_usd, discount_usd, delivery_fee_usd, total_usd, total_ves,
      total_cost_usd, gross_profit_usd, notes, cancel_reason, created_at,
      channel:sales_channels(name),
      customer:customers(full_name, phone),
      order:orders(order_number, kds_status, responsible_name),
      sale_items(product_name_snapshot, quantity, unit_price_usd, line_total_usd, notes),
      payments(currency, amount_original, reference_code, payment_method:payment_methods(name))
    `
    )
    .eq("branch_id", ctx.branch.id)
    .order("created_at", { ascending: false })
    .limit(80);

  const canCancel =
    ctx.roleCode === "superadmin" ||
    ctx.roleCode === "admin" ||
    ctx.roleCode === "manager" ||
    ctx.permissions.includes("pos.cancel_sale");

  return (
    <OrdersView
      businessName={ctx.business.name}
      taxId={ctx.business.tax_id}
      branchName={ctx.branch.name}
      receiptDisclaimer={ctx.receiptDisclaimer}
      canCancel={canCancel}
      sales={(data ?? []) as unknown as SaleOrderRecord[]}
    />
  );
}
