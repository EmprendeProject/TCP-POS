import type { AppContext } from "@/lib/context";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export type PosProduct = {
  id: string;
  name: string;
  price: number;
  imageUrl: string | null;
  categoryId: string | null;
  sku: string | null;
  barcode: string | null;
  /** null cuando el producto no controla stock (p. ej. descuenta insumos por receta). */
  stock: number | null;
};

export type PosCategory = { id: string; name: string };

export type PaymentMethod = {
  id: string;
  code: string;
  name: string;
  currency: "USD" | "VES";
  isCash: boolean;
  requiresReference: boolean;
};

export type PosData = {
  products: PosProduct[];
  categories: PosCategory[];
  methods: PaymentMethod[];
  channelId: string | null;
};

type ProductRow = {
  id: string;
  name: string;
  sale_price_usd: number;
  image_url: string | null;
  category_id: string | null;
  sku: string | null;
  barcode: string | null;
  track_inventory: boolean;
  has_recipe: boolean;
};

export async function getPosData(ctx: AppContext): Promise<PosData> {
  const supabase = await createServerSupabaseClient();

  const [productsRes, categoriesRes, methodsRes, stockRes, channelRes] = await Promise.all([
    supabase
      .from("products")
      .select("id, name, sale_price_usd, image_url, category_id, sku, barcode, track_inventory, has_recipe")
      .eq("business_id", ctx.businessId)
      .eq("is_active", true)
      .eq("is_available", true)
      .neq("product_type", "addon")
      .order("name"),
    supabase
      .from("categories")
      .select("id, name")
      .eq("business_id", ctx.businessId)
      .eq("is_active", true)
      .order("sort_order")
      .order("name"),
    supabase
      .from("payment_methods")
      .select("id, code, name, currency, is_cash, requires_reference")
      .eq("business_id", ctx.businessId)
      .eq("is_active", true)
      .order("sort_order"),
    ctx.warehouseId
      ? supabase
          .from("inventories")
          .select("product_id, quantity_on_hand")
          .eq("warehouse_id", ctx.warehouseId)
          .eq("item_type", "product")
      : Promise.resolve({ data: [] as Array<{ product_id: string; quantity_on_hand: number }> }),
    supabase.from("sales_channels").select("id").eq("business_id", ctx.businessId).eq("code", "takeaway").maybeSingle(),
  ]);

  const stockById = new Map<string, number>(
    (stockRes.data ?? []).map((r) => [r.product_id as string, Number(r.quantity_on_hand)])
  );

  const products: PosProduct[] = ((productsRes.data ?? []) as ProductRow[]).map((p) => ({
    id: p.id,
    name: p.name,
    price: Number(p.sale_price_usd),
    imageUrl: p.image_url,
    categoryId: p.category_id,
    sku: p.sku,
    barcode: p.barcode,
    stock: p.track_inventory && !p.has_recipe ? (stockById.get(p.id) ?? 0) : null,
  }));

  const usedCategories = new Set(products.map((p) => p.categoryId));

  return {
    products,
    categories: (categoriesRes.data ?? []).filter((c) => usedCategories.has(c.id)),
    methods: (methodsRes.data ?? []).map((m) => ({
      id: m.id,
      code: m.code,
      name: m.name,
      currency: m.currency,
      isCash: m.is_cash,
      requiresReference: m.requires_reference,
    })),
    channelId: channelRes.data?.id ?? null,
  };
}
