import type { AppContext } from "@/lib/context";
import { computeComboAvailable } from "@/features/inventory/combo-math";
import { createAdminSupabaseClient, isAdminClientConfigured } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import {
  PUBLIC_CATALOG_CONFIG_KEY,
  parseCatalogConfig,
  type CatalogBusinessInfo,
  type CatalogComboPart,
  type CatalogConfig,
  type CatalogOrder,
  type CatalogOrderItem,
  type CatalogOrderStatus,
  type CatalogProduct,
} from "./config";

type RawProductRow = {
  id: string;
  name: string;
  description: string | null;
  image_url: string | null;
  category_id: string | null;
  product_type: string;
  sale_price_usd: number;
  is_available: boolean;
  track_inventory: boolean;
  has_recipe: boolean;
  categories: { name: string } | null;
};

type RawComboItemRow = {
  combo_product_id: string;
  component_product_id: string | null;
  quantity: number;
};

type RawNotifOrderRow = {
  id: string;
  created_at: string;
  payload_json: unknown;
};

function parseOrderRow(row: RawNotifOrderRow): CatalogOrder | null {
  if (!row.payload_json || typeof row.payload_json !== "object") return null;
  const p = row.payload_json as Record<string, unknown>;
  if (typeof p.orderCode !== "string" || typeof p.customerName !== "string") return null;

  const rawStatus = p.status;
  const status: CatalogOrderStatus =
    rawStatus === "completed" || rawStatus === "cancelled" ? rawStatus : "pending";

  const rawItems = Array.isArray(p.items) ? p.items : [];
  const items: CatalogOrderItem[] = rawItems
    .map((it): CatalogOrderItem | null => {
      if (!it || typeof it !== "object") return null;
      const o = it as Record<string, unknown>;
      if (typeof o.productId !== "string" || typeof o.name !== "string") return null;
      return {
        productId: o.productId,
        name: o.name,
        quantity: Number(o.quantity) || 1,
        unitPriceUsd: Number(o.unitPriceUsd) || 0,
        lineTotalUsd: Number(o.lineTotalUsd) || 0,
      };
    })
    .filter((x): x is CatalogOrderItem => x !== null);

  return {
    id: row.id,
    orderCode: p.orderCode,
    status,
    createdAt: row.created_at,
    customerName: p.customerName,
    customerPhone: typeof p.customerPhone === "string" && p.customerPhone.trim() ? p.customerPhone.trim() : null,
    deliveryType: p.deliveryType === "delivery" ? "delivery" : "pickup",
    address: typeof p.address === "string" && p.address.trim() ? p.address.trim() : null,
    paymentMethod: typeof p.paymentMethod === "string" && p.paymentMethod.trim() ? p.paymentMethod.trim() : null,
    notes: typeof p.notes === "string" && p.notes.trim() ? p.notes.trim() : null,
    includeIva: Boolean(p.includeIva),
    rateUsed: Number(p.rateUsed) || 0,
    subtotalUsd: Number(p.subtotalUsd) || 0,
    taxUsd: Number(p.taxUsd) || 0,
    totalUsd: Number(p.totalUsd) || 0,
    totalVes: Number(p.totalVes) || 0,
    items,
  };
}

function mapCatalogProducts(
  rawProducts: RawProductRow[],
  stockRows: Array<{ product_id: string | null; quantity_on_hand: number }>,
  comboRows: RawComboItemRow[]
): CatalogProduct[] {
  const byId = new Map(rawProducts.map((p) => [p.id, p]));
  const stockById = new Map<string, number>();
  for (const r of stockRows) {
    if (r.product_id) stockById.set(r.product_id, Number(r.quantity_on_hand));
  }

  const comboItemsByCombo = new Map<string, CatalogComboPart[]>();
  for (const row of comboRows) {
    if (!row.component_product_id) continue;
    const comp = byId.get(row.component_product_id);
    if (!comp) continue;
    const compStock = comp.track_inventory && !comp.has_recipe ? (stockById.get(comp.id) ?? 0) : null;
    const list = comboItemsByCombo.get(row.combo_product_id) ?? [];
    list.push({
      productId: comp.id,
      name: comp.name,
      quantity: Number(row.quantity),
      stock: compStock,
    });
    comboItemsByCombo.set(row.combo_product_id, list);
  }

  return rawProducts
    .filter((p) => p.is_available)
    .map((p) => {
      const isCombo = p.product_type === "combo";
      const comboItems = isCombo ? (comboItemsByCombo.get(p.id) ?? []) : [];
      const stock = isCombo
        ? computeComboAvailable(comboItems)
        : p.track_inventory && !p.has_recipe
          ? (stockById.get(p.id) ?? 0)
          : null;

      return {
        id: p.id,
        name: p.name,
        description: p.description?.trim() || null,
        imageUrl: p.image_url,
        categoryId: p.category_id,
        categoryName: p.categories?.name ?? "Sin categoría",
        priceUsd: Number(p.sale_price_usd),
        isCombo,
        comboItems,
        stock,
      };
    });
}

export type CatalogAdminData = {
  business: CatalogBusinessInfo;
  config: CatalogConfig;
  products: CatalogProduct[];
  categories: Array<{ id: string; name: string }>;
  orders: CatalogOrder[];
  publicSupported: boolean;
};

/** Carga toda la información para el centro de Catálogo, Lista de precios y Pedidos del POS. */
export async function getCatalogAdminData(ctx: AppContext): Promise<CatalogAdminData> {
  const supabase = await createServerSupabaseClient();

  const [configRes, productsRes, categoriesRes, stockRes, comboRes, ordersRes] = await Promise.all([
    supabase
      .from("configurations")
      .select("value_json")
      .eq("business_id", ctx.businessId)
      .is("branch_id", null)
      .eq("key", PUBLIC_CATALOG_CONFIG_KEY)
      .maybeSingle(),
    supabase
      .from("products")
      .select(
        "id, name, description, image_url, category_id, product_type, sale_price_usd, is_available, track_inventory, has_recipe, categories(name)"
      )
      .eq("business_id", ctx.businessId)
      .eq("is_active", true)
      .neq("product_type", "addon")
      .order("name"),
    supabase
      .from("categories")
      .select("id, name")
      .eq("business_id", ctx.businessId)
      .eq("is_active", true)
      .order("sort_order")
      .order("name"),
    ctx.warehouseId
      ? supabase
          .from("inventories")
          .select("product_id, quantity_on_hand")
          .eq("warehouse_id", ctx.warehouseId)
          .eq("item_type", "product")
      : Promise.resolve({ data: [] as Array<{ product_id: string | null; quantity_on_hand: number }> }),
    supabase
      .from("combo_items")
      .select("combo_product_id, component_product_id, quantity")
      .eq("business_id", ctx.businessId)
      .eq("item_type", "product"),
    supabase
      .from("notifications")
      .select("id, created_at, payload_json")
      .eq("business_id", ctx.businessId)
      .eq("type", "catalog_order")
      .order("created_at", { ascending: false })
      .limit(60),
  ]);

  const products = mapCatalogProducts(
    (productsRes.data ?? []) as unknown as RawProductRow[],
    (stockRes.data ?? []) as Array<{ product_id: string | null; quantity_on_hand: number }>,
    (comboRes.data ?? []) as RawComboItemRow[]
  );

  const usedCatIds = new Set(products.map((p) => p.categoryId).filter((id): id is string => Boolean(id)));
  const orders = ((ordersRes.data ?? []) as RawNotifOrderRow[])
    .map(parseOrderRow)
    .filter((o): o is CatalogOrder => o !== null);

  return {
    business: {
      id: ctx.businessId,
      name: ctx.businessName,
      slug: ctx.businessSlug,
      logoUrl: ctx.businessLogoUrl,
      taxId: ctx.businessTaxId,
      phone: ctx.businessPhone,
      address: ctx.businessAddress,
      branchName: ctx.branchName,
      brandColor: ctx.brandColor,
      rate: ctx.rate,
    },
    config: parseCatalogConfig(configRes.data?.value_json, ctx.businessPhone),
    products,
    categories: (categoriesRes.data ?? []).filter((c) => usedCatIds.has(c.id)),
    orders,
    publicSupported: isAdminClientConfigured(),
  };
}

export type PublicCatalogLookup =
  | { status: "not_found" }
  | { status: "unavailable" }
  | { status: "disabled"; businessName: string; businessLogoUrl: string | null }
  | {
      status: "ok";
      isOwnerPreview: boolean;
      business: CatalogBusinessInfo;
      config: CatalogConfig;
      products: CatalogProduct[];
      categories: Array<{ id: string; name: string }>;
      paymentMethods: Array<{ id: string; name: string; currency: "USD" | "VES" }>;
    };

/** Carga el catálogo público de un negocio por su slug (accesible sin iniciar sesión). */
export async function getPublicCatalogBySlug(rawSlug: string): Promise<PublicCatalogLookup> {
  const slug = rawSlug.trim().toLowerCase();
  if (!slug || slug.length > 80) return { status: "not_found" };

  const hasAdmin = isAdminClientConfigured();
  const serverSupabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await serverSupabase.auth.getUser();

  if (!hasAdmin && !user) {
    return { status: "unavailable" };
  }

  const db = hasAdmin ? createAdminSupabaseClient() : serverSupabase;

  const { data: biz } = await db
    .from("businesses")
    .select("id, name, slug, owner_user_id, logo_url, tax_id, phone, address, branding_json")
    .eq("slug", slug)
    .eq("is_active", true)
    .maybeSingle();

  if (!biz) return { status: "not_found" };

  let isBusinessMember = false;
  if (user) {
    if (biz.owner_user_id === user.id) {
      isBusinessMember = true;
    } else {
      const { data: emp } = await db
        .from("employees")
        .select("id")
        .eq("business_id", biz.id)
        .eq("user_id", user.id)
        .eq("status", "active")
        .maybeSingle();
      isBusinessMember = Boolean(emp);
    }
  }

  const { data: configRow } = await db
    .from("configurations")
    .select("value_json")
    .eq("business_id", biz.id)
    .is("branch_id", null)
    .eq("key", PUBLIC_CATALOG_CONFIG_KEY)
    .maybeSingle();

  const config = parseCatalogConfig(configRow?.value_json, biz.phone);
  if (!config.enabled && !isBusinessMember) {
    return { status: "disabled", businessName: biz.name, businessLogoUrl: biz.logo_url ?? null };
  }

  const { data: branch } = await db
    .from("branches")
    .select("id, name")
    .eq("business_id", biz.id)
    .eq("is_active", true)
    .order("is_main", { ascending: false })
    .order("created_at")
    .limit(1)
    .maybeSingle();

  const [{ data: warehouse }, { data: rateRow }, productsRes, categoriesRes, comboRes, methodsRes] = await Promise.all([
    branch
      ? db
          .from("warehouses")
          .select("id")
          .eq("branch_id", branch.id)
          .eq("is_active", true)
          .order("is_default", { ascending: false })
          .limit(1)
          .maybeSingle()
      : Promise.resolve({ data: null as { id: string } | null }),
    db
      .from("exchange_rates")
      .select("rate")
      .eq("business_id", biz.id)
      .eq("is_active", true)
      .order("effective_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    db
      .from("products")
      .select(
        "id, name, description, image_url, category_id, product_type, sale_price_usd, is_available, track_inventory, has_recipe, categories(name)"
      )
      .eq("business_id", biz.id)
      .eq("is_active", true)
      .neq("product_type", "addon")
      .order("name"),
    db
      .from("categories")
      .select("id, name")
      .eq("business_id", biz.id)
      .eq("is_active", true)
      .order("sort_order")
      .order("name"),
    db
      .from("combo_items")
      .select("combo_product_id, component_product_id, quantity")
      .eq("business_id", biz.id)
      .eq("item_type", "product"),
    db
      .from("payment_methods")
      .select("id, name, currency")
      .eq("business_id", biz.id)
      .eq("is_active", true)
      .order("sort_order"),
  ]);

  const stockRes = warehouse?.id
    ? await db
        .from("inventories")
        .select("product_id, quantity_on_hand")
        .eq("warehouse_id", warehouse.id)
        .eq("item_type", "product")
    : { data: [] as Array<{ product_id: string | null; quantity_on_hand: number }> };

  let products = mapCatalogProducts(
    (productsRes.data ?? []) as unknown as RawProductRow[],
    (stockRes.data ?? []) as Array<{ product_id: string | null; quantity_on_hand: number }>,
    (comboRes.data ?? []) as RawComboItemRow[]
  );

  if (!config.includeCombos) {
    products = products.filter((p) => !p.isCombo);
  }
  if (config.hideOutOfStock) {
    products = products.filter((p) => p.stock === null || p.stock > 0);
  }

  const usedCatIds = new Set(products.map((p) => p.categoryId).filter((id): id is string => Boolean(id)));
  const branding = biz.branding_json as { primaryColor?: unknown } | null;
  const brandColor = typeof branding?.primaryColor === "string" ? branding.primaryColor : null;

  return {
    status: "ok",
    isOwnerPreview: !config.enabled && isBusinessMember,
    business: {
      id: biz.id,
      name: biz.name,
      slug: biz.slug,
      logoUrl: biz.logo_url ?? null,
      taxId: biz.tax_id ?? null,
      phone: biz.phone ?? null,
      address: biz.address ?? null,
      branchName: branch?.name ?? "Principal",
      brandColor,
      rate: Number(rateRow?.rate ?? 0),
    },
    config,
    products,
    categories: (categoriesRes.data ?? []).filter((c) => usedCatIds.has(c.id)),
    paymentMethods: (methodsRes.data ?? []).map((m) => ({
      id: m.id,
      name: m.name,
      currency: m.currency as "USD" | "VES",
    })),
  };
}
