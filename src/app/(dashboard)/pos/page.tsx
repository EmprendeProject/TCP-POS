import { getAppContext } from "@/lib/auth/context";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import {
  PosView,
  type PosAddon,
  type PosCategory,
  type PosChannel,
  type PosCustomer,
  type PosPaymentMethod,
  type PosProduct,
} from "@/modules/pos/pos-view";

export const dynamic = "force-dynamic";

export default async function PosPage() {
  const ctx = await getAppContext();
  const supabase = await createServerSupabaseClient();

  const [catRes, prodRes, chRes, pmRes, custRes] = await Promise.all([
    supabase
      .from("categories")
      .select("id, name, color")
      .eq("business_id", ctx.business.id)
      .eq("is_active", true)
      .order("sort_order", { ascending: true }),
    supabase
      .from("products")
      .select("id, category_id, sku, name, description, image_url, product_type, sale_price_usd, product_addons(addon_product_id)")
      .eq("business_id", ctx.business.id)
      .eq("is_active", true)
      .eq("is_available", true)
      .order("product_type", { ascending: true })
      .order("name", { ascending: true }),
    supabase
      .from("sales_channels")
      .select("id, code, name, commission_pct, is_delivery")
      .eq("business_id", ctx.business.id)
      .eq("is_active", true)
      .order("name", { ascending: true }),
    supabase
      .from("payment_methods")
      .select("id, code, name, currency, default_account_id, requires_reference")
      .eq("business_id", ctx.business.id)
      .eq("is_active", true)
      .order("sort_order", { ascending: true }),
    supabase
      .from("customers")
      .select("id, full_name, phone, address")
      .eq("business_id", ctx.business.id)
      .order("last_order_at", { ascending: false, nullsFirst: false })
      .limit(50),
  ]);

  const allProducts = (prodRes.data ?? []) as unknown as PosProduct[];
  const addons: PosAddon[] = allProducts
    .filter((p) => p.product_type === "addon")
    .map((p) => ({
      id: p.id,
      name: p.name,
      sale_price_usd: Number(p.sale_price_usd),
    }));

  return (
    <PosView
      businessId={ctx.business.id}
      businessName={ctx.business.name}
      taxId={ctx.business.tax_id}
      branchId={ctx.branch.id}
      branchName={ctx.branch.name}
      warehouseId={ctx.warehouse.id}
      sellerName={ctx.user.fullName}
      openCashSessionId={ctx.openCashSession?.id ?? null}
      exchangeRate={ctx.exchangeRate.rate}
      receiptDisclaimer={ctx.receiptDisclaimer}
      categories={(catRes.data ?? []) as PosCategory[]}
      products={allProducts}
      addons={addons}
      channels={(chRes.data ?? []) as PosChannel[]}
      paymentMethods={(pmRes.data ?? []) as PosPaymentMethod[]}
      initialCustomers={(custRes.data ?? []) as PosCustomer[]}
    />
  );
}
