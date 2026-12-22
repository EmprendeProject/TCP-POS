"use server";

import { randomInt } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getAppContext } from "@/lib/context";
import { formatUSD, round2 } from "@/lib/format";
import { hasPermission } from "@/lib/permissions";
import { createAdminSupabaseClient, isAdminClientConfigured } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { IVA_RATE } from "@/features/pos/cart";
import { normalizeWhatsAppPhone } from "@/features/pos/receipt";
import {
  PUBLIC_CATALOG_CONFIG_KEY,
  buildCatalogOrderWhatsAppText,
  buildWhatsAppDirectUrl,
  parseCatalogConfig,
  type CatalogOrderItem,
  type CatalogOrderStatus,
} from "./config";

const slugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(3, "El enlace debe tener al menos 3 caracteres.")
  .max(60, "El enlace es demasiado largo.")
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Usa solo letras minúsculas, números y guiones (ej. tu-combo-perrero).");

const catalogConfigSchema = z.object({
  enabled: z.boolean(),
  slug: slugSchema.optional(),
  whatsappPhone: z.string().trim().max(40),
  welcomeMessage: z.string().trim().max(240),
  showPricesVes: z.boolean(),
  hideOutOfStock: z.boolean(),
  allowOrders: z.boolean(),
  showIvaOption: z.boolean(),
  includeCombos: z.boolean(),
});

export type UpdateCatalogConfigInput = z.infer<typeof catalogConfigSchema>;

export async function updateCatalogConfigAction(
  input: UpdateCatalogConfigInput
): Promise<{ error?: string; slug?: string }> {
  const parsed = catalogConfigSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.errors[0]?.message ?? "Configuración inválida." };

  const ctx = await getAppContext();
  if (!ctx.canManageBusiness && !hasPermission(ctx.permissions, "products.manage")) {
    return { error: "No tienes permiso para configurar el catálogo." };
  }

  const d = parsed.data;
  const supabase = await createServerSupabaseClient();
  let nextSlug = ctx.businessSlug;

  if (d.slug && d.slug !== ctx.businessSlug) {
    if (!ctx.canManageBusiness) {
      return { error: "Solo el propietario o administrador puede cambiar el enlace del negocio." };
    }
    const { data: clash } = await supabase
      .from("businesses")
      .select("id")
      .eq("slug", d.slug)
      .neq("id", ctx.businessId)
      .maybeSingle();
    if (clash) {
      return { error: "Ese enlace ya está en uso por otro negocio. Prueba con otro nombre." };
    }
    const { error: slugErr } = await supabase
      .from("businesses")
      .update({ slug: d.slug, updated_at: new Date().toISOString() })
      .eq("id", ctx.businessId);
    if (slugErr) {
      if (slugErr.code === "23505") return { error: "Ese enlace ya está ocupado. Prueba con otro nombre." };
      return { error: slugErr.message };
    }
    nextSlug = d.slug;
  }

  const valueJson = {
    enabled: d.enabled,
    whatsappPhone: d.whatsappPhone,
    welcomeMessage: d.welcomeMessage,
    showPricesVes: d.showPricesVes,
    hideOutOfStock: d.hideOutOfStock,
    allowOrders: d.allowOrders,
    showIvaOption: d.showIvaOption,
    includeCombos: d.includeCombos,
  };

  const { data: existing } = await supabase
    .from("configurations")
    .select("id")
    .eq("business_id", ctx.businessId)
    .is("branch_id", null)
    .eq("key", PUBLIC_CATALOG_CONFIG_KEY)
    .maybeSingle();

  if (existing) {
    const { error } = await supabase
      .from("configurations")
      .update({ value_json: valueJson, updated_by: ctx.userId, updated_at: new Date().toISOString() })
      .eq("id", existing.id);
    if (error) return { error: error.message };
  } else {
    const { error } = await supabase.from("configurations").insert({
      business_id: ctx.businessId,
      branch_id: null,
      key: PUBLIC_CATALOG_CONFIG_KEY,
      value_json: valueJson,
      updated_by: ctx.userId,
    });
    if (error) return { error: error.message };
  }

  revalidatePath("/catalogo");
  revalidatePath(`/catalogo/${ctx.businessSlug}`);
  if (nextSlug !== ctx.businessSlug) revalidatePath(`/catalogo/${nextSlug}`);
  return { slug: nextSlug };
}

const orderStatusSchema = z.object({
  id: z.string().uuid(),
  status: z.enum(["pending", "completed", "cancelled"]),
});

export async function updateCatalogOrderStatusAction(input: {
  id: string;
  status: CatalogOrderStatus;
}): Promise<{ error?: string }> {
  const parsed = orderStatusSchema.safeParse(input);
  if (!parsed.success) return { error: "Estado inválido." };

  const ctx = await getAppContext();
  if (!hasPermission(ctx.permissions, "pos.sell") && !hasPermission(ctx.permissions, "inventory.view")) {
    return { error: "No tienes permiso para gestionar pedidos." };
  }

  const supabase = await createServerSupabaseClient();
  const { data: row } = await supabase
    .from("notifications")
    .select("id, payload_json")
    .eq("id", parsed.data.id)
    .eq("business_id", ctx.businessId)
    .eq("type", "catalog_order")
    .maybeSingle();

  if (!row) return { error: "Pedido no encontrado." };

  const payload =
    row.payload_json && typeof row.payload_json === "object"
      ? { ...(row.payload_json as Record<string, unknown>), status: parsed.data.status }
      : { status: parsed.data.status };

  const { error } = await supabase
    .from("notifications")
    .update({ payload_json: payload, is_read: true })
    .eq("id", row.id)
    .eq("business_id", ctx.businessId);
  if (error) return { error: error.message };

  revalidatePath("/catalogo");
  return {};
}

const submitOrderSchema = z.object({
  slug: z.string().trim().min(1).max(80),
  customerName: z.string().trim().min(2, "Ingresa tu nombre para identificar el pedido.").max(100),
  customerPhone: z.string().trim().max(30).optional(),
  deliveryType: z.enum(["pickup", "delivery"]).default("pickup"),
  address: z.string().trim().max(240).optional(),
  paymentMethod: z.string().trim().max(60).optional(),
  notes: z.string().trim().max(300).optional(),
  includeIva: z.boolean().default(false),
  items: z
    .array(
      z.object({
        productId: z.string().uuid(),
        quantity: z.number().int().min(1).max(999),
      })
    )
    .min(1, "Agrega al menos un producto al pedido.")
    .max(50, "Demasiados productos en un solo pedido."),
});

export type SubmitCatalogOrderInput = z.infer<typeof submitOrderSchema>;

export type SubmitCatalogOrderResult = {
  error?: string;
  order?: {
    orderCode: string;
    totalUsd: number;
    totalVes: number;
    whatsappText: string;
    whatsappUrl: string;
    hasBusinessWhatsApp: boolean;
  };
};

/** Acción pública para registrar un pedido desde /catalogo/[slug] y generar el enlace de WhatsApp. */
export async function submitCatalogOrderAction(input: SubmitCatalogOrderInput): Promise<SubmitCatalogOrderResult> {
  const parsed = submitOrderSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.errors[0]?.message ?? "Revisa los datos de tu pedido." };

  const d = parsed.data;
  if (d.deliveryType === "delivery" && (!d.address || d.address.trim().length < 5)) {
    return { error: "Indica la dirección para el delivery." };
  }

  const slug = d.slug.toLowerCase();
  const hasAdmin = isAdminClientConfigured();
  const serverSupabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await serverSupabase.auth.getUser();

  if (!hasAdmin && !user) {
    return { error: "El envío de pedidos no está disponible en este momento." };
  }

  const db = hasAdmin ? createAdminSupabaseClient() : serverSupabase;

  const { data: biz } = await db
    .from("businesses")
    .select("id, name, owner_user_id, phone")
    .eq("slug", slug)
    .eq("is_active", true)
    .maybeSingle();

  if (!biz) return { error: "Este catálogo no existe o fue desactivado." };

  const { data: configRow } = await db
    .from("configurations")
    .select("value_json")
    .eq("business_id", biz.id)
    .is("branch_id", null)
    .eq("key", PUBLIC_CATALOG_CONFIG_KEY)
    .maybeSingle();

  const config = parseCatalogConfig(configRow?.value_json, biz.phone);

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

  if (!config.enabled && !isBusinessMember) {
    return { error: "Este catálogo está pausado temporalmente." };
  }
  if (!config.allowOrders) {
    return { error: "Este catálogo es solo informativo y no recibe pedidos en línea." };
  }

  const { data: branch } = await db
    .from("branches")
    .select("id")
    .eq("business_id", biz.id)
    .eq("is_active", true)
    .order("is_main", { ascending: false })
    .order("created_at")
    .limit(1)
    .maybeSingle();

  const [{ data: warehouse }, { data: rateRow }, { data: allProducts }, { data: comboRows }] = await Promise.all([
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
      .select("id, name, product_type, sale_price_usd, is_available, track_inventory, has_recipe")
      .eq("business_id", biz.id)
      .eq("is_active", true),
    db
      .from("combo_items")
      .select("combo_product_id, component_product_id, quantity")
      .eq("business_id", biz.id)
      .eq("item_type", "product"),
  ]);

  const stockRes = warehouse?.id
    ? await db
        .from("inventories")
        .select("product_id, quantity_on_hand")
        .eq("warehouse_id", warehouse.id)
        .eq("item_type", "product")
    : { data: [] as Array<{ product_id: string | null; quantity_on_hand: number }> };

  const prodMap = new Map((allProducts ?? []).map((p) => [p.id, p]));
  const stockById = new Map<string, number>();
  for (const r of stockRes.data ?? []) {
    if (r.product_id) stockById.set(r.product_id, Number(r.quantity_on_hand));
  }

  const comboMap = new Map<string, Array<{ componentId: string; quantity: number }>>();
  for (const c of comboRows ?? []) {
    if (!c.component_product_id) continue;
    const list = comboMap.get(c.combo_product_id) ?? [];
    list.push({ componentId: c.component_product_id, quantity: Number(c.quantity) });
    comboMap.set(c.combo_product_id, list);
  }

  // Consolidar ítems repetidos y validar existencia, disponibilidad y stock compartido (incluidos combos).
  const qtyByProd = new Map<string, number>();
  for (const item of d.items) {
    qtyByProd.set(item.productId, (qtyByProd.get(item.productId) ?? 0) + item.quantity);
  }

  const requiredStock = new Map<string, number>();
  const resolvedItems: CatalogOrderItem[] = [];

  for (const [productId, quantity] of qtyByProd.entries()) {
    const prod = prodMap.get(productId);
    if (!prod || !prod.is_available) {
      return { error: "Uno de los productos ya no está disponible. Actualiza la página e intenta de nuevo." };
    }
    if (prod.product_type === "combo" && !config.includeCombos) {
      return { error: `“${prod.name}” no está habilitado en este catálogo.` };
    }

    if (prod.product_type === "combo") {
      for (const part of comboMap.get(prod.id) ?? []) {
        const comp = prodMap.get(part.componentId);
        if (comp && comp.track_inventory && !comp.has_recipe) {
          requiredStock.set(comp.id, (requiredStock.get(comp.id) ?? 0) + part.quantity * quantity);
        }
      }
    } else if (prod.track_inventory && !prod.has_recipe) {
      requiredStock.set(prod.id, (requiredStock.get(prod.id) ?? 0) + quantity);
    }

    const unitPriceUsd = round2(Number(prod.sale_price_usd));
    resolvedItems.push({
      productId: prod.id,
      name: prod.name,
      quantity,
      unitPriceUsd,
      lineTotalUsd: round2(unitPriceUsd * quantity),
    });
  }

  for (const [prodId, needed] of requiredStock.entries()) {
    const avail = stockById.get(prodId) ?? 0;
    if (needed > avail + 1e-9) {
      const compName = prodMap.get(prodId)?.name ?? "un producto";
      return {
        error:
          avail <= 0
            ? `Lo sentimos, “${compName}” se acaba de agotar.`
            : `No alcanza el stock disponible de “${compName}” para completar tu pedido.`,
      };
    }
  }

  const rateUsed = Number(rateRow?.rate ?? 0);
  const includeIva = config.showIvaOption && d.includeIva;
  const subtotalUsd = round2(resolvedItems.reduce((sum, it) => sum + it.lineTotalUsd, 0));
  const taxUsd = includeIva ? round2(subtotalUsd * IVA_RATE) : 0;
  const totalUsd = round2(subtotalUsd + taxUsd);
  const totalVes = rateUsed > 0 ? round2(totalUsd * rateUsed) : 0;
  const orderCode = `PED-${randomInt(1000, 9999)}`;
  const itemCount = resolvedItems.reduce((sum, it) => sum + it.quantity, 0);

  const payload = {
    orderCode,
    status: "pending" as CatalogOrderStatus,
    customerName: d.customerName,
    customerPhone: d.customerPhone || null,
    deliveryType: d.deliveryType,
    address: d.deliveryType === "delivery" ? d.address || null : null,
    paymentMethod: d.paymentMethod || null,
    notes: d.notes || null,
    includeIva,
    rateUsed,
    subtotalUsd,
    taxUsd,
    totalUsd,
    totalVes,
    items: resolvedItems,
  };

  await db.from("notifications").insert({
    business_id: biz.id,
    branch_id: branch?.id ?? null,
    severity: "info",
    type: "catalog_order",
    title: `Nuevo pedido ${orderCode} · ${d.customerName}`,
    message: `${itemCount} ${itemCount === 1 ? "producto" : "productos"} · ${formatUSD(totalUsd)} (${d.deliveryType === "delivery" ? "Delivery" : "Retiro"})`,
    payload_json: payload,
  });

  const targetPhone = config.whatsappPhone || biz.phone || "";
  const whatsappText = buildCatalogOrderWhatsAppText({
    businessName: biz.name,
    orderCode,
    customerName: d.customerName,
    customerPhone: d.customerPhone || null,
    deliveryType: d.deliveryType,
    address: d.deliveryType === "delivery" ? d.address || null : null,
    paymentMethod: d.paymentMethod || null,
    notes: d.notes || null,
    includeIva,
    rateUsed,
    showVes: config.showPricesVes,
    subtotalUsd,
    taxUsd,
    totalUsd,
    totalVes,
    items: resolvedItems,
  });

  const hasBusinessWhatsApp = normalizeWhatsAppPhone(targetPhone).length > 0;
  const whatsappUrl = buildWhatsAppDirectUrl(targetPhone, whatsappText);

  revalidatePath("/catalogo");
  return {
    order: {
      orderCode,
      totalUsd,
      totalVes,
      whatsappText,
      whatsappUrl,
      hasBusinessWhatsApp,
    },
  };
}
