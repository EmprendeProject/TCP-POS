import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { dayKey, formatRate, formatUSD, round2, startOfDay } from "@/lib/format";
import { computeComboAvailable } from "@/features/inventory/combo-math";
import { IVA_RATE, normalize } from "@/features/pos/cart";
import { fetchLiveRates, fetchTasaBCV, fetchTasaUSDT } from "@/features/settings/rates";
import { PUBLIC_CATALOG_CONFIG_KEY, parseCatalogConfig, type CatalogOrderStatus } from "@/features/catalog/config";
import type { AgentExecutionContext } from "./keys";

/* ==========================================================================
   Especificación única de herramientas (compartida por Gemini, OpenAPI y MCP)
   ========================================================================== */

export type JsonSchemaProp = {
  type: "string" | "number" | "integer" | "boolean" | "array" | "object";
  description: string;
  enum?: string[];
  items?: JsonSchemaProp;
  properties?: Record<string, JsonSchemaProp>;
  required?: string[];
};

export type AgentToolSpec = {
  name: string;
  label: string;
  description: string;
  mutating: boolean;
  /** Si es true, solo se expone al asistente web integrado (navegación / carrito UI). */
  webOnly?: boolean;
  parameters: {
    type: "object";
    properties: Record<string, JsonSchemaProp>;
    required?: string[];
  };
};

export type UiAction =
  | { type: "navigate"; path: "/" | "/vender" | "/caja" | "/inventario" | "/catalogo" | "/equipo" }
  | {
      type: "load_pos_cart";
      businessId: string;
      lines: Array<{ productId: string; qty: number }>;
      includeIva: boolean;
      discount?: number;
      navigateToPos: boolean;
    };

export type ToolRunResult = {
  ok: boolean;
  summary: string;
  mutated?: boolean;
  data?: unknown;
  error?: string;
  uiAction?: UiAction;
};

export const AGENT_TOOL_SPECS: AgentToolSpec[] = [
  {
    name: "get_business_overview",
    label: "Resumen del negocio",
    description:
      "Obtiene el panorama completo en vivo del negocio: ventas y ganancia de hoy, ayer, 7 y 30 días, métodos de pago, top productos, estado de caja, tasa activa, alertas de stock bajo/agotado y pedidos pendientes del catálogo.",
    mutating: false,
    parameters: { type: "object", properties: {} },
  },
  {
    name: "search_products",
    label: "Buscar productos y combos",
    description:
      "Busca o lista productos y combos del inventario con precio USD/Bs, costo, stock actual y componentes de combos. Úsalo antes de editar, ajustar stock, armar combos o registrar ventas.",
    mutating: false,
    parameters: {
      type: "object",
      properties: {
        query: { type: "string", description: "Texto a buscar por nombre, categoría o SKU (opcional)." },
        filter: {
          type: "string",
          enum: ["all", "combos", "low_stock", "out_of_stock"],
          description: "Filtro rápido de productos.",
        },
        limit: { type: "integer", description: "Máximo de resultados (1 a 60, por defecto 25)." },
      },
    },
  },
  {
    name: "create_product",
    label: "Crear producto",
    description: "Crea un nuevo producto individual en el inventario con precio, costo, categoría y stock inicial.",
    mutating: true,
    parameters: {
      type: "object",
      properties: {
        name: { type: "string", description: "Nombre del producto (mínimo 2 caracteres)." },
        priceUsd: { type: "number", description: "Precio de venta en USD." },
        costUsd: { type: "number", description: "Costo unitario en USD (por defecto 0)." },
        category: { type: "string", description: "Nombre de la categoría (se crea si no existe)." },
        initialStock: { type: "number", description: "Stock inicial en unidades (por defecto 0)." },
        minStock: { type: "number", description: "Stock mínimo para alertas (por defecto 0)." },
        sku: { type: "string", description: "Código o SKU opcional." },
      },
      required: ["name", "priceUsd"],
    },
  },
  {
    name: "update_product",
    label: "Actualizar producto",
    description:
      "Actualiza nombre, precio, costo, categoría, stock mínimo, SKU o disponibilidad de un producto existente (por productId o productName). Recalcula costos de combos asociados automáticamente.",
    mutating: true,
    parameters: {
      type: "object",
      properties: {
        productId: { type: "string", description: "UUID del producto (opcional si indicas productName)." },
        productName: { type: "string", description: "Nombre actual del producto para ubicarlo." },
        name: { type: "string", description: "Nuevo nombre (opcional)." },
        priceUsd: { type: "number", description: "Nuevo precio de venta en USD (opcional)." },
        costUsd: { type: "number", description: "Nuevo costo unitario en USD (opcional, solo productos individuales)." },
        category: { type: "string", description: "Nueva categoría (opcional)." },
        minStock: { type: "number", description: "Nuevo stock mínimo (opcional)." },
        sku: { type: "string", description: "Nuevo SKU (opcional)." },
        isAvailable: { type: "boolean", description: "Si está visible/disponible para vender (opcional)." },
      },
    },
  },
  {
    name: "save_combo",
    label: "Crear o actualizar combo",
    description:
      "Crea un combo nuevo o convierte/actualiza un producto existente en combo con sus productos componentes y cantidades. Al vender el combo se descontarán automáticamente esos productos del inventario.",
    mutating: true,
    parameters: {
      type: "object",
      properties: {
        comboId: { type: "string", description: "UUID si estás editando o convirtiendo un producto existente." },
        name: { type: "string", description: "Nombre del combo (ej. 'Combo Ahumado')." },
        priceUsd: { type: "number", description: "Precio de venta del combo en USD." },
        category: { type: "string", description: "Categoría (por defecto 'Combos')." },
        components: {
          type: "array",
          description: "Lista de productos individuales que conforman el combo.",
          items: {
            type: "object",
            description: "Componente del combo",
            properties: {
              productId: { type: "string", description: "UUID del producto componente (opcional si das productName)." },
              productName: { type: "string", description: "Nombre del producto componente (ej. 'Salchicha Frigos')." },
              quantity: { type: "number", description: "Cantidad que descuenta cada combo (acepta enteros o decimales como 0.3)." },
            },
            required: ["quantity"],
          },
        },
      },
      required: ["name", "priceUsd", "components"],
    },
  },
  {
    name: "adjust_stock",
    label: "Ajustar inventario",
    description:
      "Registra una entrada ('in'), salida ('out') o conteo físico exacto ('count') de stock para un producto individual. Actualiza el kárdex e inventario.",
    mutating: true,
    parameters: {
      type: "object",
      properties: {
        productId: { type: "string", description: "UUID del producto (opcional si das productName)." },
        productName: { type: "string", description: "Nombre del producto." },
        kind: { type: "string", enum: ["in", "out", "count"], description: "'in' suma, 'out' resta, 'count' fija el total exacto." },
        quantity: { type: "number", description: "Cantidad de unidades." },
        unitCostUsd: { type: "number", description: "Costo unitario opcional en entradas para actualizar el costo." },
        reason: { type: "string", enum: ["waste", "damaged", "expired", "other"], description: "Motivo en caso de salida ('out')." },
        note: { type: "string", description: "Nota opcional para el movimiento." },
      },
      required: ["kind", "quantity"],
    },
  },
  {
    name: "archive_product",
    label: "Archivar producto",
    description: "Archiva (desactiva) un producto o combo del inventario por productId o productName.",
    mutating: true,
    parameters: {
      type: "object",
      properties: {
        productId: { type: "string", description: "UUID del producto." },
        productName: { type: "string", description: "Nombre del producto." },
      },
    },
  },
  {
    name: "get_exchange_rate",
    label: "Consultar tasa del día",
    description: "Consulta la tasa activa en el POS junto con las cotizaciones en vivo de BCV y USDT.",
    mutating: false,
    parameters: { type: "object", properties: {} },
  },
  {
    name: "update_exchange_rate",
    label: "Actualizar tasa del día",
    description: "Actualiza la tasa de cambio del POS usando la tasa oficial BCV en vivo, USDT en vivo o un monto manual en bolívares.",
    mutating: true,
    parameters: {
      type: "object",
      properties: {
        source: { type: "string", enum: ["bcv", "usdt", "manual"], description: "Fuente de la tasa." },
        rate: { type: "number", description: "Monto en Bs por USD (requerido solo si source es 'manual')." },
      },
      required: ["source"],
    },
  },
  {
    name: "get_sales_history",
    label: "Historial de ventas",
    description: "Consulta las ventas recientes del negocio con sus productos, montos USD/Bs, IVA y métodos de pago.",
    mutating: false,
    parameters: {
      type: "object",
      properties: {
        range: { type: "string", enum: ["today", "yesterday", "7d", "30d", "all"], description: "Período a consultar (por defecto 'today')." },
        limit: { type: "integer", description: "Máximo de ventas a devolver (por defecto 20, máx 50)." },
      },
    },
  },
  {
    name: "register_sale",
    label: "Registrar venta",
    description:
      "Registra una venta completa en el POS (requiere caja abierta). Descuenta stock de productos y componentes de combos automáticamente, acredita cuentas y calcula IVA 16% si se solicita.",
    mutating: true,
    parameters: {
      type: "object",
      properties: {
        items: {
          type: "array",
          description: "Productos o combos vendidos.",
          items: {
            type: "object",
            description: "Ítem de venta",
            properties: {
              productId: { type: "string", description: "UUID del producto/combo (opcional si das productName)." },
              productName: { type: "string", description: "Nombre del producto/combo." },
              quantity: { type: "number", description: "Cantidad vendida (mayor a 0)." },
            },
            required: ["quantity"],
          },
        },
        paymentMethod: {
          type: "string",
          description: "Nombre o código del método de pago (ej. 'Punto de Venta Bs', 'Efectivo $', 'Pago Móvil', 'Zelle'). Si no se indica usa 'Punto de Venta Bs'.",
        },
        reference: { type: "string", description: "Referencia opcional del pago." },
        discountUsd: { type: "number", description: "Descuento opcional en USD (por defecto 0)." },
        includeIva: { type: "boolean", description: "Si es true, suma 16% de IVA al total cobrado." },
      },
      required: ["items"],
    },
  },
  {
    name: "get_cash_status",
    label: "Estado de caja",
    description: "Consulta si la caja está abierta o cerrada, fondo inicial, totales cobrados por método de pago, efectivo esperado USD/Bs y cierres recientes.",
    mutating: false,
    parameters: { type: "object", properties: {} },
  },
  {
    name: "manage_cash_session",
    label: "Abrir o cerrar caja",
    description: "Abre un turno de caja ('open') con fondo inicial USD/Bs, o cierra el turno abierto ('close') con el efectivo contado USD/Bs y calcula diferencias.",
    mutating: true,
    parameters: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["open", "close"], description: "'open' para abrir caja, 'close' para cerrar el turno actual." },
        usdAmount: { type: "number", description: "Efectivo USD (fondo inicial al abrir o contado al cerrar)." },
        vesAmount: { type: "number", description: "Efectivo Bs (fondo inicial al abrir o contado al cerrar)." },
        notes: { type: "string", description: "Nota opcional del turno." },
      },
      required: ["action", "usdAmount", "vesAmount"],
    },
  },
  {
    name: "list_catalog_orders",
    label: "Pedidos del catálogo",
    description: "Lista los pedidos recibidos desde el catálogo público online (pendientes, atendidos o todos).",
    mutating: false,
    parameters: {
      type: "object",
      properties: {
        status: { type: "string", enum: ["pending", "completed", "cancelled", "all"], description: "Filtro de estado (por defecto 'pending')." },
      },
    },
  },
  {
    name: "update_catalog_order_status",
    label: "Actualizar estado de pedido",
    description: "Marca un pedido del catálogo (por orderCode como 'PED-4821' o por id) como atendido, cancelado o pendiente.",
    mutating: true,
    parameters: {
      type: "object",
      properties: {
        orderCode: { type: "string", description: "Código del pedido (ej. 'PED-4821')." },
        orderId: { type: "string", description: "UUID interno del pedido (opcional si das orderCode)." },
        status: { type: "string", enum: ["pending", "completed", "cancelled"], description: "Nuevo estado." },
      },
      required: ["status"],
    },
  },
  {
    name: "configure_catalog",
    label: "Configurar catálogo público",
    description: "Consulta o actualiza la configuración del catálogo público (activar/pausar, WhatsApp, mostrar Bs, ocultar agotados, permitir pedidos, IVA) y devuelve la ruta pública.",
    mutating: true,
    parameters: {
      type: "object",
      properties: {
        enabled: { type: "boolean", description: "Activar (true) o pausar (false) el catálogo público." },
        whatsappPhone: { type: "string", description: "Teléfono WhatsApp para recibir pedidos." },
        welcomeMessage: { type: "string", description: "Mensaje de bienvenida." },
        showPricesVes: { type: "boolean", description: "Mostrar precios en Bs." },
        hideOutOfStock: { type: "boolean", description: "Ocultar productos agotados." },
        allowOrders: { type: "boolean", description: "Permitir que clientes armen pedidos." },
        showIvaOption: { type: "boolean", description: "Mostrar opción de IVA 16%." },
        includeCombos: { type: "boolean", description: "Incluir combos en el catálogo." },
      },
    },
  },
  {
    name: "navigate_app",
    label: "Ir a pantalla del POS",
    description: "Navega al usuario directamente a una sección de la web: '/' (Inicio), '/vender', '/caja', '/inventario', '/catalogo' o '/equipo'.",
    mutating: false,
    webOnly: true,
    parameters: {
      type: "object",
      properties: {
        path: {
          type: "string",
          enum: ["/", "/vender", "/caja", "/inventario", "/catalogo", "/equipo"],
          description: "Ruta destino dentro del POS.",
        },
      },
      required: ["path"],
    },
  },
  {
    name: "load_pos_cart",
    label: "Cargar carrito en Vender",
    description:
      "Carga productos/combos o un pedido del catálogo (por orderCode) directamente en el carrito de Vender y lleva al usuario a /vender listo para cobrar.",
    mutating: false,
    webOnly: true,
    parameters: {
      type: "object",
      properties: {
        orderCode: { type: "string", description: "Código de un pedido del catálogo (ej. 'PED-4821') para cargarlo completo (opcional)." },
        items: {
          type: "array",
          description: "Lista manual de productos a cargar en el carrito (si no usas orderCode).",
          items: {
            type: "object",
            description: "Ítem para carrito",
            properties: {
              productId: { type: "string", description: "UUID del producto." },
              productName: { type: "string", description: "Nombre del producto." },
              quantity: { type: "number", description: "Cantidad." },
            },
            required: ["quantity"],
          },
        },
        includeIva: { type: "boolean", description: "Activar IVA 16% en el carrito (por defecto false)." },
      },
    },
  },
];

export function getExternalToolSpecs(): AgentToolSpec[] {
  return AGENT_TOOL_SPECS.filter((t) => !t.webOnly);
}

export function getWebToolSpecs(): AgentToolSpec[] {
  return AGENT_TOOL_SPECS;
}

/* ==========================================================================
   Helpers internos de resolución, stock y recálculo (compatibles con API Key)
   ========================================================================== */

type ProductLight = {
  id: string;
  name: string;
  sku: string | null;
  category_id: string | null;
  product_type: string;
  sale_price_usd: number;
  manual_cost_usd: number;
  calculated_cost_usd: number;
  min_stock: number;
  has_recipe: boolean;
  track_inventory: boolean;
  is_available: boolean;
  categories?: { name: string } | null;
};

function slugify(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)+/g, "");
}

async function resolveCategoryId(db: SupabaseClient, businessId: string, name?: string): Promise<string | null> {
  const clean = name?.trim();
  if (!clean) return null;
  const slug = slugify(clean) || "general";
  const { data: found } = await db
    .from("categories")
    .select("id")
    .eq("business_id", businessId)
    .eq("slug", slug)
    .maybeSingle();
  if (found) return found.id;
  const { data: created, error } = await db
    .from("categories")
    .insert({ business_id: businessId, name: clean, slug, color: "#CDEB7C", icon: "package" })
    .select("id")
    .single();
  if (error) throw new Error(error.message);
  return created.id;
}

async function loadActiveProducts(db: SupabaseClient, businessId: string): Promise<ProductLight[]> {
  const { data } = await db
    .from("products")
    .select(
      "id, name, sku, category_id, product_type, sale_price_usd, manual_cost_usd, calculated_cost_usd, min_stock, has_recipe, track_inventory, is_available, categories(name)"
    )
    .eq("business_id", businessId)
    .eq("is_active", true)
    .neq("product_type", "addon")
    .order("name");
  return (data ?? []) as unknown as ProductLight[];
}

function findProductMatch(
  products: ProductLight[],
  productId?: string,
  productName?: string
): { product?: ProductLight; error?: string } {
  if (productId) {
    const byId = products.find((p) => p.id === productId);
    if (byId) return { product: byId };
    return { error: `No encontré un producto con ID ${productId}.` };
  }
  const q = normalize((productName ?? "").trim());
  if (!q) return { error: "Indica el nombre o ID del producto." };

  const exact = products.find((p) => normalize(p.name) === q || (p.sku && normalize(p.sku) === q));
  if (exact) return { product: exact };

  const matches = products.filter((p) => normalize(p.name).includes(q));
  if (matches.length === 1) return { product: matches[0] };
  if (matches.length > 1) {
    const sample = matches
      .slice(0, 6)
      .map((m) => `“${m.name}”`)
      .join(", ");
    return { error: `Hay varios productos parecidos a “${productName}”: ${sample}. Indica cuál exactamente.` };
  }
  return { error: `No encontré ningún producto llamado “${productName}”.` };
}

/** Recalcula costos de combos sin depender de auth.uid() (funciona tanto en sesión como con API Key). */
async function syncComboCosts(ctx: AgentExecutionContext): Promise<void> {
  if (ctx.mode === "session") {
    await ctx.db.rpc("recalculate_recipe_and_product_costs", { p_business_id: ctx.businessId });
    return;
  }
  const [{ data: products }, { data: comboRows }] = await Promise.all([
    ctx.db
      .from("products")
      .select("id, product_type, calculated_cost_usd, manual_cost_usd")
      .eq("business_id", ctx.businessId)
      .eq("is_active", true),
    ctx.db
      .from("combo_items")
      .select("combo_product_id, component_product_id, quantity")
      .eq("business_id", ctx.businessId)
      .eq("item_type", "product"),
  ]);
  const costById = new Map<string, number>();
  for (const p of products ?? []) {
    costById.set(p.id, Number(p.calculated_cost_usd) || Number(p.manual_cost_usd) || 0);
  }
  const comboTotals = new Map<string, number>();
  for (const row of comboRows ?? []) {
    if (!row.component_product_id) continue;
    const prev = comboTotals.get(row.combo_product_id) ?? 0;
    comboTotals.set(row.combo_product_id, prev + (costById.get(row.component_product_id) ?? 0) * Number(row.quantity));
  }
  for (const [comboId, total] of comboTotals.entries()) {
    const rounded = round2(total);
    await ctx.db
      .from("products")
      .update({ calculated_cost_usd: rounded, manual_cost_usd: rounded, updated_at: new Date().toISOString() })
      .eq("id", comboId)
      .eq("business_id", ctx.businessId);
  }
}

async function adjustProductStockDirect(
  ctx: AgentExecutionContext,
  params: {
    product: ProductLight;
    kind: "in" | "out" | "count";
    quantity: number;
    unitCostUsd?: number;
    reason?: "waste" | "damaged" | "expired" | "other";
    note?: string;
  }
): Promise<{ balance: number; delta: number }> {
  if (!ctx.warehouseId) throw new Error("Tu sucursal no tiene un almacén configurado.");
  const OUT_MAP = { waste: "waste", damaged: "damaged", expired: "expired", other: "manual_out" } as const;
  const movementType =
    params.kind === "in"
      ? params.unitCostUsd && params.unitCostUsd > 0
        ? "purchase_in"
        : "manual_in"
      : params.kind === "out"
        ? OUT_MAP[params.reason ?? "other"]
        : "physical_count";

  if (!params.product.track_inventory) {
    await ctx.db.from("products").update({ track_inventory: true }).eq("id", params.product.id);
  }

  if (ctx.mode === "session") {
    const { data, error } = await ctx.db.rpc("adjust_inventory_atomic", {
      p_business_id: ctx.businessId,
      p_branch_id: ctx.branchId,
      p_warehouse_id: ctx.warehouseId,
      p_item_type: "product",
      p_item_id: params.product.id,
      p_movement_type: movementType,
      p_input_qty: params.quantity,
      p_use_purchase_unit: false,
      p_unit_cost_usd: params.kind === "in" && params.unitCostUsd && params.unitCostUsd > 0 ? params.unitCostUsd : null,
      p_notes: params.note || `Ajustado por ${ctx.sourceLabel}`,
    });
    if (error) throw new Error(error.message);
    const out = data as { balance_after: number; delta: number };
    return { balance: Number(out.balance_after), delta: Number(out.delta) };
  }

  // Modo API Key (service role sin auth.uid()): replica exacta de adjust_inventory_atomic.
  const { data: inv } = await ctx.db
    .from("inventories")
    .select("id, quantity_on_hand, avg_unit_cost_usd")
    .eq("warehouse_id", ctx.warehouseId)
    .eq("product_id", params.product.id)
    .maybeSingle();

  const curQty = Number(inv?.quantity_on_hand ?? 0);
  const delta =
    params.kind === "in"
      ? params.quantity
      : params.kind === "out"
        ? -params.quantity
        : params.quantity - curQty;
  const newBalance = Math.round((curQty + delta) * 10000) / 10000;
  const unitCost =
    params.unitCostUsd ??
    (Number(params.product.calculated_cost_usd) || Number(params.product.manual_cost_usd) || Number(inv?.avg_unit_cost_usd ?? 0));

  if (inv) {
    const { error } = await ctx.db
      .from("inventories")
      .update({ quantity_on_hand: newBalance, avg_unit_cost_usd: unitCost, updated_at: new Date().toISOString() })
      .eq("id", inv.id);
    if (error) throw new Error(error.message);
  } else {
    const { error } = await ctx.db.from("inventories").insert({
      business_id: ctx.businessId,
      branch_id: ctx.branchId,
      warehouse_id: ctx.warehouseId,
      item_type: "product",
      product_id: params.product.id,
      quantity_on_hand: newBalance,
      min_stock: Number(params.product.min_stock),
      avg_unit_cost_usd: unitCost,
    });
    if (error) throw new Error(error.message);
  }

  if (delta > 0 && params.unitCostUsd && params.unitCostUsd > 0 && !params.product.has_recipe) {
    await ctx.db
      .from("products")
      .update({ manual_cost_usd: params.unitCostUsd, calculated_cost_usd: params.unitCostUsd, updated_at: new Date().toISOString() })
      .eq("id", params.product.id);
  }

  await ctx.db.from("inventory_movements").insert({
    business_id: ctx.businessId,
    branch_id: ctx.branchId,
    warehouse_id: ctx.warehouseId,
    item_type: "product",
    product_id: params.product.id,
    movement_type: movementType,
    quantity_delta: delta,
    unit_cost_usd: unitCost,
    balance_after: newBalance,
    reference_type: "manual",
    notes: params.note || `Ajustado por ${ctx.sourceLabel}`,
    is_demo: false,
    created_by: ctx.userId || null,
  });

  return { balance: newBalance, delta };
}

async function auditToolCall(
  ctx: AgentExecutionContext,
  toolName: string,
  args: Record<string, unknown>,
  summary: string
): Promise<void> {
  await ctx.db.from("audit_logs").insert({
    business_id: ctx.businessId,
    branch_id: ctx.branchId,
    actor_user_id: ctx.userId || null,
    action: `agent_tool_${toolName}`,
    entity_table: "agent_actions",
    new_data_json: {
      source: ctx.sourceLabel,
      tool: toolName,
      summary,
      args,
    },
  });
}

/* ==========================================================================
   Ejecutor central de herramientas
   ========================================================================== */

export async function executeAgentTool(
  toolName: string,
  rawArgs: Record<string, unknown> | undefined,
  ctx: AgentExecutionContext
): Promise<ToolRunResult> {
  const args = rawArgs ?? {};
  try {
    const result = await dispatchTool(toolName, args, ctx);
    if (result.ok && result.mutated) {
      await auditToolCall(ctx, toolName, args, result.summary);
    }
    return result;
  } catch (err) {
    return {
      ok: false,
      summary: `Error en ${toolName}`,
      error: err instanceof Error ? err.message : "Error ejecutando la herramienta.",
    };
  }
}

async function dispatchTool(
  toolName: string,
  args: Record<string, unknown>,
  ctx: AgentExecutionContext
): Promise<ToolRunResult> {
  switch (toolName) {
    case "get_business_overview":
      return handleOverview(ctx);
    case "search_products":
      return handleSearchProducts(args, ctx);
    case "create_product":
      return handleCreateProduct(args, ctx);
    case "update_product":
      return handleUpdateProduct(args, ctx);
    case "save_combo":
      return handleSaveCombo(args, ctx);
    case "adjust_stock":
      return handleAdjustStock(args, ctx);
    case "archive_product":
      return handleArchiveProduct(args, ctx);
    case "get_exchange_rate":
      return handleGetExchangeRate(ctx);
    case "update_exchange_rate":
      return handleUpdateExchangeRate(args, ctx);
    case "get_sales_history":
      return handleGetSalesHistory(args, ctx);
    case "register_sale":
      return handleRegisterSale(args, ctx);
    case "get_cash_status":
      return handleGetCashStatus(ctx);
    case "manage_cash_session":
      return handleManageCashSession(args, ctx);
    case "list_catalog_orders":
      return handleListCatalogOrders(args, ctx);
    case "update_catalog_order_status":
      return handleUpdateCatalogOrderStatus(args, ctx);
    case "configure_catalog":
      return handleConfigureCatalog(args, ctx);
    case "navigate_app":
      return handleNavigateApp(args);
    case "load_pos_cart":
      return handleLoadPosCart(args, ctx);
    default:
      return { ok: false, summary: "Herramienta desconocida", error: `La herramienta “${toolName}” no existe.` };
  }
}

/* ---------- 1. Overview ---------- */

async function handleOverview(ctx: AgentExecutionContext): Promise<ToolRunResult> {
  const todayStart = startOfDay(0);
  const weekStart = startOfDay(6);
  const monthStart = startOfDay(29);
  const todayKey = dayKey(todayStart);
  const yesterdayKey = dayKey(startOfDay(1));

  const [salesRes, itemsRes, products, stockRes, ordersRes] = await Promise.all([
    ctx.db
      .from("sales")
      .select("created_at, total_usd, total_ves, gross_profit_usd")
      .eq("business_id", ctx.businessId)
      .eq("branch_id", ctx.branchId)
      .eq("status", "completed")
      .gte("created_at", monthStart.toISOString()),
    ctx.db
      .from("sale_items")
      .select("product_name_snapshot, quantity, line_total_usd, sales!inner(status, created_at, branch_id)")
      .eq("business_id", ctx.businessId)
      .eq("sales.branch_id", ctx.branchId)
      .eq("sales.status", "completed")
      .gte("sales.created_at", monthStart.toISOString()),
    loadActiveProducts(ctx.db, ctx.businessId),
    ctx.warehouseId
      ? ctx.db
          .from("inventories")
          .select("product_id, quantity_on_hand")
          .eq("warehouse_id", ctx.warehouseId)
          .eq("item_type", "product")
      : Promise.resolve({ data: [] as Array<{ product_id: string; quantity_on_hand: number }> }),
    ctx.db
      .from("notifications")
      .select("id, payload_json")
      .eq("business_id", ctx.businessId)
      .eq("type", "catalog_order")
      .order("created_at", { ascending: false })
      .limit(40),
  ]);

  let todayUsd = 0;
  let todayVes = 0;
  let todayProfit = 0;
  let todayCount = 0;
  let yesterdayUsd = 0;
  let weekUsd = 0;
  let monthUsd = 0;
  let monthProfit = 0;

  for (const s of salesRes.data ?? []) {
    const usd = Number(s.total_usd);
    const ves = Number(s.total_ves);
    const profit = Number(s.gross_profit_usd);
    const created = new Date(s.created_at);
    const k = dayKey(created);
    monthUsd += usd;
    monthProfit += profit;
    if (created >= weekStart) weekUsd += usd;
    if (k === todayKey) {
      todayUsd += usd;
      todayVes += ves;
      todayProfit += profit;
      todayCount += 1;
    } else if (k === yesterdayKey) {
      yesterdayUsd += usd;
    }
  }

  const topMap = new Map<string, { name: string; qty: number; revenueUsd: number }>();
  for (const it of itemsRes.data ?? []) {
    const cur = topMap.get(it.product_name_snapshot) ?? { name: it.product_name_snapshot, qty: 0, revenueUsd: 0 };
    cur.qty = round2(cur.qty + Number(it.quantity));
    cur.revenueUsd = round2(cur.revenueUsd + Number(it.line_total_usd));
    topMap.set(it.product_name_snapshot, cur);
  }

  const stockById = new Map<string, number>((stockRes.data ?? []).map((r) => [r.product_id, Number(r.quantity_on_hand)]));
  const lowStock: Array<{ name: string; qty: number; minStock: number }> = [];
  const outOfStock: string[] = [];
  let combosCount = 0;

  for (const p of products) {
    if (p.product_type === "combo") {
      combosCount += 1;
      continue;
    }
    if (!p.track_inventory || p.has_recipe) continue;
    const qty = stockById.get(p.id) ?? 0;
    if (qty <= 0) outOfStock.push(p.name);
    else if (Number(p.min_stock) > 0 && qty <= Number(p.min_stock)) {
      lowStock.push({ name: p.name, qty, minStock: Number(p.min_stock) });
    }
  }

  const pendingCatalogOrders = (ordersRes.data ?? []).filter((r) => {
    const p = r.payload_json as { status?: string } | null;
    return !p?.status || p.status === "pending";
  }).length;

  return {
    ok: true,
    summary: "Resumen del negocio consultado",
    data: {
      business: {
        name: ctx.businessName,
        branch: ctx.branchName,
        catalogPath: `/catalogo/${ctx.businessSlug}`,
        exchangeRateBsPerUsd: ctx.rate,
        cashOpen: ctx.openSession !== null,
      },
      sales: {
        today: { count: todayCount, totalUsd: round2(todayUsd), totalVes: round2(todayVes), grossProfitUsd: round2(todayProfit) },
        yesterdayUsd: round2(yesterdayUsd),
        last7DaysUsd: round2(weekUsd),
        last30DaysUsd: round2(monthUsd),
        last30DaysProfitUsd: round2(monthProfit),
        topProducts30d: [...topMap.values()].sort((a, b) => b.revenueUsd - a.revenueUsd).slice(0, 8),
      },
      inventory: {
        totalProducts: products.length,
        combosCount,
        outOfStockCount: outOfStock.length,
        outOfStockSample: outOfStock.slice(0, 10),
        lowStockCount: lowStock.length,
        lowStockSample: lowStock.slice(0, 10),
      },
      pendingCatalogOrders,
    },
  };
}

/* ---------- 2. Search Products ---------- */

async function handleSearchProducts(args: Record<string, unknown>, ctx: AgentExecutionContext): Promise<ToolRunResult> {
  const query = normalize(typeof args.query === "string" ? args.query.trim() : "");
  const filter = typeof args.filter === "string" ? args.filter : "all";
  const limit = Math.min(Math.max(Number(args.limit) || 25, 1), 60);

  const [products, stockRes, comboRes] = await Promise.all([
    loadActiveProducts(ctx.db, ctx.businessId),
    ctx.warehouseId
      ? ctx.db
          .from("inventories")
          .select("product_id, quantity_on_hand")
          .eq("warehouse_id", ctx.warehouseId)
          .eq("item_type", "product")
      : Promise.resolve({ data: [] as Array<{ product_id: string; quantity_on_hand: number }> }),
    ctx.db
      .from("combo_items")
      .select("combo_product_id, component_product_id, quantity")
      .eq("business_id", ctx.businessId)
      .eq("item_type", "product"),
  ]);

  const byId = new Map(products.map((p) => [p.id, p]));
  const stockById = new Map<string, number>((stockRes.data ?? []).map((r) => [r.product_id, Number(r.quantity_on_hand)]));
  const comboMap = new Map<string, Array<{ productId: string; name: string; quantity: number; stock: number | null }>>();

  for (const row of comboRes.data ?? []) {
    if (!row.component_product_id) continue;
    const comp = byId.get(row.component_product_id);
    if (!comp) continue;
    const list = comboMap.get(row.combo_product_id) ?? [];
    list.push({
      productId: comp.id,
      name: comp.name,
      quantity: Number(row.quantity),
      stock: comp.has_recipe ? null : (stockById.get(comp.id) ?? 0),
    });
    comboMap.set(row.combo_product_id, list);
  }

  const enriched = products.map((p) => {
    const isCombo = p.product_type === "combo";
    const components = isCombo ? (comboMap.get(p.id) ?? []) : [];
    const stock = isCombo
      ? computeComboAvailable(components)
      : p.has_recipe
        ? null
        : (stockById.get(p.id) ?? 0);
    const priceUsd = round2(Number(p.sale_price_usd));
    return {
      id: p.id,
      name: p.name,
      sku: p.sku,
      category: p.categories?.name ?? null,
      type: isCombo ? "combo" : "simple",
      priceUsd,
      priceVes: ctx.rate > 0 ? round2(priceUsd * ctx.rate) : null,
      costUsd: round2(Number(p.calculated_cost_usd) || Number(p.manual_cost_usd) || 0),
      stock,
      minStock: Number(p.min_stock),
      isAvailable: p.is_available,
      ...(isCombo ? { components } : {}),
    };
  });

  const filtered = enriched.filter((p) => {
    if (filter === "combos" && p.type !== "combo") return false;
    if (filter === "out_of_stock" && (p.stock === null || p.stock > 0)) return false;
    if (filter === "low_stock" && (p.stock === null || p.stock <= 0 || !(p.minStock > 0 && p.stock <= p.minStock))) {
      return false;
    }
    if (!query) return true;
    return (
      normalize(p.name).includes(query) ||
      normalize(p.category ?? "").includes(query) ||
      normalize(p.sku ?? "").includes(query)
    );
  });

  return {
    ok: true,
    summary: `${filtered.length} productos encontrados`,
    data: { totalMatched: filtered.length, items: filtered.slice(0, limit) },
  };
}

/* ---------- 3. Create Product ---------- */

async function handleCreateProduct(args: Record<string, unknown>, ctx: AgentExecutionContext): Promise<ToolRunResult> {
  const name = typeof args.name === "string" ? args.name.trim() : "";
  const priceUsd = Number(args.priceUsd);
  const costUsd = args.costUsd !== undefined ? Number(args.costUsd) : 0;
  const initialStock = args.initialStock !== undefined ? Number(args.initialStock) : 0;
  const minStock = args.minStock !== undefined ? Number(args.minStock) : 0;
  const category = typeof args.category === "string" ? args.category.trim() : undefined;
  const sku = typeof args.sku === "string" ? args.sku.trim() : undefined;

  if (name.length < 2) return { ok: false, summary: "Nombre inválido", error: "El nombre debe tener al menos 2 caracteres." };
  if (!Number.isFinite(priceUsd) || priceUsd < 0) return { ok: false, summary: "Precio inválido", error: "Indica un precio en USD válido." };
  if (!Number.isFinite(costUsd) || costUsd < 0) return { ok: false, summary: "Costo inválido", error: "El costo no puede ser negativo." };
  if (!Number.isFinite(initialStock) || initialStock < 0) return { ok: false, summary: "Stock inválido", error: "El stock inicial no puede ser negativo." };
  if (!ctx.warehouseId) return { ok: false, summary: "Sin almacén", error: "La sucursal no tiene un almacén configurado." };

  const categoryId = await resolveCategoryId(ctx.db, ctx.businessId, category);
  const { data: created, error } = await ctx.db
    .from("products")
    .insert({
      business_id: ctx.businessId,
      category_id: categoryId,
      name,
      sku: sku || null,
      product_type: "simple",
      sale_price_usd: round2(priceUsd),
      manual_cost_usd: round2(costUsd),
      calculated_cost_usd: round2(costUsd),
      has_recipe: false,
      track_inventory: true,
      min_stock: Math.max(minStock, 0),
      is_available: true,
      is_active: true,
    })
    .select("id, name, sale_price_usd, manual_cost_usd, min_stock, has_recipe, track_inventory, product_type, sku, category_id, calculated_cost_usd, is_available")
    .single();
  if (error || !created) return { ok: false, summary: "Error creando producto", error: error?.message ?? "No se pudo crear." };

  if (initialStock > 0) {
    await adjustProductStockDirect(ctx, {
      product: created as unknown as ProductLight,
      kind: "in",
      quantity: initialStock,
      unitCostUsd: costUsd > 0 ? costUsd : undefined,
      note: `Stock inicial (${ctx.sourceLabel})`,
    });
  } else {
    await ctx.db.from("inventories").insert({
      business_id: ctx.businessId,
      branch_id: ctx.branchId,
      warehouse_id: ctx.warehouseId,
      item_type: "product",
      product_id: created.id,
      quantity_on_hand: 0,
      min_stock: Math.max(minStock, 0),
      avg_unit_cost_usd: round2(costUsd),
    });
  }

  return {
    ok: true,
    mutated: true,
    summary: `Producto creado: ${name} (${formatUSD(priceUsd)})`,
    data: { id: created.id, name, priceUsd: round2(priceUsd), costUsd: round2(costUsd), initialStock, category: category ?? null },
  };
}

/* ---------- 4. Update Product ---------- */

async function handleUpdateProduct(args: Record<string, unknown>, ctx: AgentExecutionContext): Promise<ToolRunResult> {
  const products = await loadActiveProducts(ctx.db, ctx.businessId);
  const found = findProductMatch(
    products,
    typeof args.productId === "string" ? args.productId : undefined,
    typeof args.productName === "string" ? args.productName : undefined
  );
  if (!found.product) return { ok: false, summary: "Producto no encontrado", error: found.error };
  const target = found.product;

  const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (typeof args.name === "string" && args.name.trim().length >= 2) patch.name = args.name.trim();
  if (args.priceUsd !== undefined) {
    const p = Number(args.priceUsd);
    if (!Number.isFinite(p) || p < 0) return { ok: false, summary: "Precio inválido", error: "Precio USD inválido." };
    patch.sale_price_usd = round2(p);
  }
  if (args.costUsd !== undefined && target.product_type !== "combo" && !target.has_recipe) {
    const c = Number(args.costUsd);
    if (!Number.isFinite(c) || c < 0) return { ok: false, summary: "Costo inválido", error: "Costo USD inválido." };
    patch.manual_cost_usd = round2(c);
    patch.calculated_cost_usd = round2(c);
  }
  if (args.minStock !== undefined && target.product_type !== "combo") {
    const m = Number(args.minStock);
    if (!Number.isFinite(m) || m < 0) return { ok: false, summary: "Stock mínimo inválido", error: "Stock mínimo inválido." };
    patch.min_stock = m;
  }
  if (typeof args.sku === "string") patch.sku = args.sku.trim() || null;
  if (typeof args.isAvailable === "boolean") patch.is_available = args.isAvailable;
  if (typeof args.category === "string" && args.category.trim()) {
    patch.category_id = await resolveCategoryId(ctx.db, ctx.businessId, args.category.trim());
  }

  const { error } = await ctx.db
    .from("products")
    .update(patch)
    .eq("id", target.id)
    .eq("business_id", ctx.businessId);
  if (error) return { ok: false, summary: "Error actualizando producto", error: error.message };

  if (patch.min_stock !== undefined && ctx.warehouseId) {
    await ctx.db
      .from("inventories")
      .update({ min_stock: patch.min_stock })
      .eq("warehouse_id", ctx.warehouseId)
      .eq("product_id", target.id);
  }

  if (patch.manual_cost_usd !== undefined) {
    await syncComboCosts(ctx);
  }

  const finalName = (patch.name as string | undefined) ?? target.name;
  return {
    ok: true,
    mutated: true,
    summary: `Actualizado: ${finalName}`,
    data: {
      id: target.id,
      name: finalName,
      priceUsd: (patch.sale_price_usd as number | undefined) ?? Number(target.sale_price_usd),
      costUsd: (patch.calculated_cost_usd as number | undefined) ?? Number(target.calculated_cost_usd),
    },
  };
}

/* ---------- 5. Save Combo ---------- */

async function handleSaveCombo(args: Record<string, unknown>, ctx: AgentExecutionContext): Promise<ToolRunResult> {
  const name = typeof args.name === "string" ? args.name.trim() : "";
  const priceUsd = Number(args.priceUsd);
  const category = typeof args.category === "string" && args.category.trim() ? args.category.trim() : "Combos";
  const rawComponents = Array.isArray(args.components) ? args.components : [];

  if (name.length < 2) return { ok: false, summary: "Nombre inválido", error: "Ingresa el nombre del combo." };
  if (!Number.isFinite(priceUsd) || priceUsd < 0) return { ok: false, summary: "Precio inválido", error: "Ingresa un precio válido." };
  if (rawComponents.length === 0) return { ok: false, summary: "Sin componentes", error: "Indica al menos un producto componente." };

  const products = await loadActiveProducts(ctx.db, ctx.businessId);
  let existingId = typeof args.comboId === "string" ? args.comboId : undefined;
  if (!existingId) {
    const sameName = products.find((p) => normalize(p.name) === normalize(name));
    if (sameName) existingId = sameName.id;
  }

  const resolvedMap = new Map<string, { product: ProductLight; quantity: number }>();
  for (const raw of rawComponents) {
    if (!raw || typeof raw !== "object") continue;
    const obj = raw as Record<string, unknown>;
    const qty = Number(obj.quantity);
    if (!Number.isFinite(qty) || qty <= 0) {
      return { ok: false, summary: "Cantidad inválida", error: "Cada componente debe tener cantidad mayor a 0." };
    }
    const found = findProductMatch(
      products,
      typeof obj.productId === "string" ? obj.productId : undefined,
      typeof obj.productName === "string" ? obj.productName : undefined
    );
    if (!found.product) return { ok: false, summary: "Componente no encontrado", error: found.error };
    if (found.product.product_type === "combo") {
      return { ok: false, summary: "Combo anidado no permitido", error: `“${found.product.name}” ya es un combo; solo agrega productos individuales.` };
    }
    if (existingId && found.product.id === existingId) {
      return { ok: false, summary: "Auto-referencia", error: "Un combo no puede incluirse a sí mismo." };
    }
    const prev = resolvedMap.get(found.product.id);
    resolvedMap.set(found.product.id, {
      product: found.product,
      quantity: Math.round(((prev?.quantity ?? 0) + qty) * 10000) / 10000,
    });
  }

  if (resolvedMap.size === 0) {
    return { ok: false, summary: "Sin componentes válidos", error: "Agrega al menos un componente válido." };
  }

  const components = [...resolvedMap.values()];
  const computedCost = round2(
    components.reduce(
      (sum, c) => sum + (Number(c.product.calculated_cost_usd) || Number(c.product.manual_cost_usd) || 0) * c.quantity,
      0
    )
  );
  const categoryId = await resolveCategoryId(ctx.db, ctx.businessId, category);

  let comboId = existingId;
  if (comboId) {
    const { error } = await ctx.db
      .from("products")
      .update({
        name,
        category_id: categoryId,
        product_type: "combo",
        track_inventory: false,
        sale_price_usd: round2(priceUsd),
        manual_cost_usd: computedCost,
        calculated_cost_usd: computedCost,
        min_stock: 0,
        updated_at: new Date().toISOString(),
      })
      .eq("id", comboId)
      .eq("business_id", ctx.businessId);
    if (error) return { ok: false, summary: "Error guardando combo", error: error.message };

    await ctx.db
      .from("combo_items")
      .delete()
      .eq("business_id", ctx.businessId)
      .eq("combo_product_id", comboId)
      .eq("item_type", "product");
  } else {
    const { data: created, error } = await ctx.db
      .from("products")
      .insert({
        business_id: ctx.businessId,
        category_id: categoryId,
        name,
        product_type: "combo",
        sale_price_usd: round2(priceUsd),
        manual_cost_usd: computedCost,
        calculated_cost_usd: computedCost,
        has_recipe: false,
        track_inventory: false,
        min_stock: 0,
        is_available: true,
        is_active: true,
      })
      .select("id")
      .single();
    if (error || !created) return { ok: false, summary: "Error creando combo", error: error?.message ?? "No se pudo crear el combo." };
    comboId = created.id;
  }

  const { error: ciErr } = await ctx.db.from("combo_items").insert(
    components.map((c) => ({
      business_id: ctx.businessId,
      combo_product_id: comboId!,
      item_type: "product",
      component_product_id: c.product.id,
      ingredient_id: null,
      quantity: c.quantity,
      exclude_component_packaging: true,
    }))
  );
  if (ciErr) return { ok: false, summary: "Error en componentes", error: ciErr.message };

  const untracked = components.filter((c) => !c.product.has_recipe && !c.product.track_inventory).map((c) => c.product.id);
  if (untracked.length > 0) {
    await ctx.db.from("products").update({ track_inventory: true }).eq("business_id", ctx.businessId).in("id", untracked);
  }

  await syncComboCosts(ctx);

  return {
    ok: true,
    mutated: true,
    summary: `Combo guardado: ${name} (${formatUSD(priceUsd)})`,
    data: {
      id: comboId,
      name,
      priceUsd: round2(priceUsd),
      computedCostUsd: computedCost,
      components: components.map((c) => ({ productId: c.product.id, name: c.product.name, quantity: c.quantity })),
    },
  };
}

/* ---------- 6. Adjust Stock ---------- */

async function handleAdjustStock(args: Record<string, unknown>, ctx: AgentExecutionContext): Promise<ToolRunResult> {
  const kind = args.kind;
  if (kind !== "in" && kind !== "out" && kind !== "count") {
    return { ok: false, summary: "Tipo de movimiento inválido", error: "kind debe ser 'in', 'out' o 'count'." };
  }
  const quantity = Number(args.quantity);
  if (!Number.isFinite(quantity) || quantity < 0 || (kind !== "count" && quantity === 0)) {
    return { ok: false, summary: "Cantidad inválida", error: "Ingresa una cantidad válida." };
  }

  const products = await loadActiveProducts(ctx.db, ctx.businessId);
  const found = findProductMatch(
    products,
    typeof args.productId === "string" ? args.productId : undefined,
    typeof args.productName === "string" ? args.productName : undefined
  );
  if (!found.product) return { ok: false, summary: "Producto no encontrado", error: found.error };
  const target = found.product;

  if (target.product_type === "combo") {
    return { ok: false, summary: "No ajustable en combos", error: "El stock de un combo se calcula desde sus componentes. Ajusta cada producto individual." };
  }
  if (target.has_recipe) {
    return { ok: false, summary: "Producto con receta", error: "Este producto descuenta insumos por receta." };
  }

  const unitCostUsd = args.unitCostUsd !== undefined ? Number(args.unitCostUsd) : undefined;
  const reason =
    args.reason === "waste" || args.reason === "damaged" || args.reason === "expired" || args.reason === "other"
      ? args.reason
      : "other";
  const note = typeof args.note === "string" ? args.note.trim() : undefined;

  const { balance, delta } = await adjustProductStockDirect(ctx, {
    product: target,
    kind,
    quantity,
    unitCostUsd: unitCostUsd && Number.isFinite(unitCostUsd) && unitCostUsd > 0 ? unitCostUsd : undefined,
    reason,
    note,
  });

  if (kind === "in" && unitCostUsd && unitCostUsd > 0) {
    await syncComboCosts(ctx);
  }

  return {
    ok: true,
    mutated: true,
    summary: `Stock de ${target.name}: ${balance} uds (${delta >= 0 ? "+" : ""}${delta})`,
    data: { productId: target.id, name: target.name, delta, newBalance: balance },
  };
}

/* ---------- 7. Archive Product ---------- */

async function handleArchiveProduct(args: Record<string, unknown>, ctx: AgentExecutionContext): Promise<ToolRunResult> {
  const products = await loadActiveProducts(ctx.db, ctx.businessId);
  const found = findProductMatch(
    products,
    typeof args.productId === "string" ? args.productId : undefined,
    typeof args.productName === "string" ? args.productName : undefined
  );
  if (!found.product) return { ok: false, summary: "Producto no encontrado", error: found.error };

  const { data: refs } = await ctx.db
    .from("combo_items")
    .select("combo_product_id")
    .eq("business_id", ctx.businessId)
    .eq("item_type", "product")
    .eq("component_product_id", found.product.id);
  const activeParentNames = (refs ?? [])
    .map((r) => products.find((p) => p.id === r.combo_product_id && p.product_type === "combo")?.name)
    .filter((n): n is string => Boolean(n));
  if (activeParentNames.length > 0) {
    return {
      ok: false,
      summary: "Usado en combos",
      error: `No se puede archivar “${found.product.name}” porque forma parte de: ${activeParentNames.join(", ")}.`,
    };
  }

  const { error } = await ctx.db
    .from("products")
    .update({ is_active: false, updated_at: new Date().toISOString() })
    .eq("id", found.product.id)
    .eq("business_id", ctx.businessId);
  if (error) return { ok: false, summary: "Error archivando", error: error.message };

  return {
    ok: true,
    mutated: true,
    summary: `Archivado: ${found.product.name}`,
    data: { id: found.product.id, name: found.product.name },
  };
}

/* ---------- 8 & 9. Exchange Rate ---------- */

async function handleGetExchangeRate(ctx: AgentExecutionContext): Promise<ToolRunResult> {
  const live = await fetchLiveRates();
  return {
    ok: true,
    summary: `Tasa actual Bs ${formatRate(ctx.rate)}`,
    data: {
      activeRateBsPerUsd: ctx.rate,
      liveBcv: live.bcv,
      liveUsdt: live.usdt,
    },
  };
}

async function handleUpdateExchangeRate(args: Record<string, unknown>, ctx: AgentExecutionContext): Promise<ToolRunResult> {
  const source = args.source;
  if (source !== "bcv" && source !== "usdt" && source !== "manual") {
    return { ok: false, summary: "Fuente inválida", error: "source debe ser 'bcv', 'usdt' o 'manual'." };
  }

  let nextRate = 0;
  let dbSource: "bcv_auto" | "custom_manual" = "custom_manual";
  let notes: string | null = null;

  if (source === "bcv") {
    const quote = await fetchTasaBCV();
    if (!quote) return { ok: false, summary: "BCV no disponible", error: "No se pudo consultar la tasa BCV en este momento." };
    nextRate = quote.rate;
    dbSource = "bcv_auto";
    notes = `Dólar BCV oficial (${ctx.sourceLabel})`;
  } else if (source === "usdt") {
    const quote = await fetchTasaUSDT();
    if (!quote) return { ok: false, summary: "USDT no disponible", error: "No se pudo consultar la tasa USDT en este momento." };
    nextRate = quote.rate;
    dbSource = "custom_manual";
    notes = `USDT Binance P2P (${ctx.sourceLabel})`;
  } else {
    nextRate = Number(args.rate);
    if (!Number.isFinite(nextRate) || nextRate <= 0) {
      return { ok: false, summary: "Tasa inválida", error: "Indica una tasa manual mayor a 0." };
    }
    notes = `Tasa manual (${ctx.sourceLabel})`;
  }

  await ctx.db.from("exchange_rates").update({ is_active: false }).eq("business_id", ctx.businessId).eq("is_active", true);
  const { error } = await ctx.db.from("exchange_rates").insert({
    business_id: ctx.businessId,
    source: dbSource,
    rate: nextRate,
    is_active: true,
    notes,
    created_by: ctx.userId || null,
  });
  if (error) return { ok: false, summary: "Error guardando tasa", error: error.message };

  ctx.rate = nextRate;
  return {
    ok: true,
    mutated: true,
    summary: `Tasa actualizada (${source.toUpperCase()}): Bs ${formatRate(nextRate)}`,
    data: { source, rateBsPerUsd: nextRate },
  };
}

/* ---------- 10. Sales History ---------- */

async function handleGetSalesHistory(args: Record<string, unknown>, ctx: AgentExecutionContext): Promise<ToolRunResult> {
  const range = typeof args.range === "string" ? args.range : "today";
  const limit = Math.min(Math.max(Number(args.limit) || 20, 1), 50);

  let q = ctx.db
    .from("sales")
    .select(
      "id, sale_number, created_at, status, subtotal_usd, discount_usd, delivery_fee_usd, notes, total_usd, total_ves, exchange_rate_used, sale_items(product_name_snapshot, quantity, line_total_usd), payments(currency, amount_original, payment_methods(name))"
    )
    .eq("business_id", ctx.businessId)
    .eq("branch_id", ctx.branchId)
    .order("created_at", { ascending: false })
    .limit(limit);

  if (range === "today") q = q.gte("created_at", startOfDay(0).toISOString());
  else if (range === "yesterday") q = q.gte("created_at", startOfDay(1).toISOString()).lt("created_at", startOfDay(0).toISOString());
  else if (range === "7d") q = q.gte("created_at", startOfDay(6).toISOString());
  else if (range === "30d") q = q.gte("created_at", startOfDay(29).toISOString());

  const { data, error } = await q;
  if (error) return { ok: false, summary: "Error consultando ventas", error: error.message };

  const sales = (data ?? []).map((s) => ({
    number: s.sale_number,
    createdAt: s.created_at,
    status: s.status,
    subtotalUsd: Number(s.subtotal_usd),
    discountUsd: Number(s.discount_usd),
    taxUsd: typeof s.notes === "string" && s.notes.includes("IVA 16%") ? Number(s.delivery_fee_usd) : 0,
    totalUsd: Number(s.total_usd),
    totalVes: Number(s.total_ves),
    items: ((s.sale_items ?? []) as Array<{ product_name_snapshot: string; quantity: number; line_total_usd: number }>).map((i) => ({
      name: i.product_name_snapshot,
      qty: Number(i.quantity),
      totalUsd: Number(i.line_total_usd),
    })),
    payments: ((s.payments ?? []) as unknown as Array<{ currency: string; amount_original: number; payment_methods: { name: string } | null }>).map(
      (p) => ({
        method: p.payment_methods?.name ?? "Pago",
        currency: p.currency,
        amount: Number(p.amount_original),
      })
    ),
  }));

  const completedTotalUsd = round2(sales.filter((s) => s.status === "completed").reduce((sum, s) => sum + s.totalUsd, 0));
  return {
    ok: true,
    summary: `${sales.length} ventas (${formatUSD(completedTotalUsd)})`,
    data: { range, count: sales.length, completedTotalUsd, sales },
  };
}

/* ---------- 11. Register Sale ---------- */

async function handleRegisterSale(args: Record<string, unknown>, ctx: AgentExecutionContext): Promise<ToolRunResult> {
  if (!ctx.openSession) {
    return { ok: false, summary: "Caja cerrada", error: "La caja está cerrada. Ábrela primero antes de registrar ventas." };
  }
  if (!ctx.warehouseId) {
    return { ok: false, summary: "Sin almacén", error: "Tu sucursal no tiene un almacén configurado." };
  }
  if (ctx.rate <= 0) {
    return { ok: false, summary: "Sin tasa", error: "Configura la tasa del día antes de cobrar." };
  }

  const rawItems = Array.isArray(args.items) ? args.items : [];
  if (rawItems.length === 0) return { ok: false, summary: "Carrito vacío", error: "Indica al menos un producto para vender." };

  const discountUsd = Math.max(Number(args.discountUsd) || 0, 0);
  const includeIva = Boolean(args.includeIva);
  const paymentQuery = normalize(typeof args.paymentMethod === "string" ? args.paymentMethod.trim() : "");
  const reference = typeof args.reference === "string" ? args.reference.trim().slice(0, 80) : undefined;

  const [products, methodsRes, channelRes, comboRes] = await Promise.all([
    loadActiveProducts(ctx.db, ctx.businessId),
    ctx.db
      .from("payment_methods")
      .select("id, code, name, currency, default_account_id")
      .eq("business_id", ctx.businessId)
      .eq("is_active", true)
      .order("sort_order"),
    ctx.db.from("sales_channels").select("id").eq("business_id", ctx.businessId).eq("code", "takeaway").maybeSingle(),
    ctx.db
      .from("combo_items")
      .select("combo_product_id, component_product_id, quantity")
      .eq("business_id", ctx.businessId)
      .eq("item_type", "product"),
  ]);

  const methods = methodsRes.data ?? [];
  const chosenMethod =
    (paymentQuery
      ? methods.find((m) => normalize(m.code) === paymentQuery || normalize(m.name).includes(paymentQuery))
      : undefined) ??
    methods.find((m) => m.code === "pos_card_ves") ??
    methods[0];

  if (!chosenMethod) {
    return { ok: false, summary: "Sin método de pago", error: "No hay métodos de pago activos configurados." };
  }

  const resolvedItems: Array<{ product: ProductLight; quantity: number }> = [];
  for (const raw of rawItems) {
    if (!raw || typeof raw !== "object") continue;
    const obj = raw as Record<string, unknown>;
    const qty = Number(obj.quantity);
    if (!Number.isFinite(qty) || qty <= 0) {
      return { ok: false, summary: "Cantidad inválida", error: "Todas las cantidades deben ser mayores a 0." };
    }
    const found = findProductMatch(
      products,
      typeof obj.productId === "string" ? obj.productId : undefined,
      typeof obj.productName === "string" ? obj.productName : undefined
    );
    if (!found.product) return { ok: false, summary: "Producto no encontrado", error: found.error };
    resolvedItems.push({ product: found.product, quantity: qty });
  }

  const subtotalUsd = round2(resolvedItems.reduce((s, it) => s + round2(Number(it.product.sale_price_usd) * it.quantity), 0));
  const baseUsd = round2(Math.max(subtotalUsd - discountUsd, 0));
  const taxUsd = includeIva ? round2(baseUsd * IVA_RATE) : 0;
  const totalUsd = round2(baseUsd + taxUsd);
  const totalVes = round2(totalUsd * ctx.rate);
  if (totalUsd <= 0) return { ok: false, summary: "Total inválido", error: "El total de la venta debe ser mayor a cero." };

  const payAmountOriginal = chosenMethod.currency === "USD" ? totalUsd : totalVes;

  if (ctx.mode === "session") {
    const { data, error } = await ctx.db.rpc("process_pos_sale", {
      p_business_id: ctx.businessId,
      p_branch_id: ctx.branchId,
      p_warehouse_id: ctx.warehouseId,
      p_cash_session_id: ctx.openSession.id,
      p_channel_id: channelRes.data?.id ?? null,
      p_customer_id: null,
      p_order_type: "takeaway",
      p_idempotency_key: randomUUID(),
      p_discount_usd: discountUsd,
      p_delivery_fee_usd: taxUsd,
      p_notes: includeIva && taxUsd > 0 ? "IVA 16%" : null,
      p_status: "completed",
      p_items: resolvedItems.map((i) => ({ product_id: i.product.id, quantity: i.quantity })),
      p_payments: [
        {
          payment_method_id: chosenMethod.id,
          amount_original: payAmountOriginal,
          reference_code: reference || null,
        },
      ],
    });
    if (error) return { ok: false, summary: "Error registrando venta", error: error.message };
    const sale = data as { sale_number: string; total_usd: number; total_ves: number };
    return {
      ok: true,
      mutated: true,
      summary: `Venta ${sale.sale_number} registrada (${formatUSD(Number(sale.total_usd))})`,
      data: {
        saleNumber: sale.sale_number,
        totalUsd: Number(sale.total_usd),
        totalVes: Number(sale.total_ves),
        taxUsd,
        paymentMethod: chosenMethod.name,
      },
    };
  }

  // Modo API Key (service role sin auth.uid()): inserta venta + sale_items + explosión de stock (combos incluidos) + pagos + cuenta financiera.
  const { count } = await ctx.db
    .from("sales")
    .select("id", { count: "exact", head: true })
    .eq("business_id", ctx.businessId);
  const seq = (count ?? 0) + 1;
  const now = new Date();
  const yymmdd = `${String(now.getUTCFullYear()).slice(-2)}${String(now.getUTCMonth() + 1).padStart(2, "0")}${String(now.getUTCDate()).padStart(2, "0")}`;
  const saleNumber = `V-${yymmdd}-${String(seq).padStart(4, "0")}`;

  const totalCostUsd = round2(
    resolvedItems.reduce(
      (s, it) => s + (Number(it.product.calculated_cost_usd) || Number(it.product.manual_cost_usd) || 0) * it.quantity,
      0
    )
  );
  const grossProfitUsd = round2(baseUsd - totalCostUsd);

  const { data: saleRow, error: saleErr } = await ctx.db
    .from("sales")
    .insert({
      business_id: ctx.businessId,
      branch_id: ctx.branchId,
      sale_number: saleNumber,
      idempotency_key: randomUUID(),
      cash_session_id: ctx.openSession.id,
      seller_user_id: ctx.userId || null,
      channel_id: channelRes.data?.id ?? null,
      order_type: "takeaway",
      status: "completed",
      document_type: "internal_receipt",
      exchange_rate_used: ctx.rate,
      exchange_rate_source: "custom_manual",
      subtotal_usd: subtotalUsd,
      discount_usd: discountUsd,
      channel_commission_usd: 0,
      delivery_fee_usd: taxUsd,
      total_usd: totalUsd,
      total_ves: totalVes,
      total_cost_usd: totalCostUsd,
      gross_profit_usd: grossProfitUsd,
      notes: includeIva && taxUsd > 0 ? `IVA 16% · ${ctx.sourceLabel}` : ctx.sourceLabel,
      is_demo: false,
    })
    .select("id")
    .single();
  if (saleErr || !saleRow) return { ok: false, summary: "Error creando venta", error: saleErr?.message ?? "Error creando venta." };

  await ctx.db.from("sale_items").insert(
    resolvedItems.map((it) => ({
      business_id: ctx.businessId,
      sale_id: saleRow.id,
      product_id: it.product.id,
      product_name_snapshot: it.product.name,
      quantity: it.quantity,
      unit_price_usd: Number(it.product.sale_price_usd),
      unit_cost_usd_snapshot: Number(it.product.calculated_cost_usd) || Number(it.product.manual_cost_usd) || 0,
      line_total_usd: round2(Number(it.product.sale_price_usd) * it.quantity),
      addons_json: [],
    }))
  );

  // Explosión consolidada de stock (incluyendo componentes de combos).
  const prodById = new Map(products.map((p) => [p.id, p]));
  const deductions = new Map<string, number>();
  for (const it of resolvedItems) {
    if (it.product.product_type === "combo") {
      for (const c of comboRes.data ?? []) {
        if (c.combo_product_id !== it.product.id || !c.component_product_id) continue;
        const comp = prodById.get(c.component_product_id);
        if (comp && !comp.has_recipe && comp.track_inventory) {
          deductions.set(comp.id, (deductions.get(comp.id) ?? 0) + Number(c.quantity) * it.quantity);
        }
      }
    } else if (!it.product.has_recipe && it.product.track_inventory) {
      deductions.set(it.product.id, (deductions.get(it.product.id) ?? 0) + it.quantity);
    }
  }

  for (const [prodId, qtyToDeduct] of deductions.entries()) {
    const prod = prodById.get(prodId);
    if (!prod) continue;
    const { data: inv } = await ctx.db
      .from("inventories")
      .select("id, quantity_on_hand")
      .eq("warehouse_id", ctx.warehouseId)
      .eq("product_id", prodId)
      .maybeSingle();
    const cur = Number(inv?.quantity_on_hand ?? 0);
    const next = Math.round((cur - qtyToDeduct) * 10000) / 10000;
    const cost = Number(prod.calculated_cost_usd) || Number(prod.manual_cost_usd) || 0;
    if (inv) {
      await ctx.db.from("inventories").update({ quantity_on_hand: next, updated_at: new Date().toISOString() }).eq("id", inv.id);
    } else {
      await ctx.db.from("inventories").insert({
        business_id: ctx.businessId,
        branch_id: ctx.branchId,
        warehouse_id: ctx.warehouseId,
        item_type: "product",
        product_id: prodId,
        quantity_on_hand: next,
        min_stock: Number(prod.min_stock),
        avg_unit_cost_usd: cost,
      });
    }
    await ctx.db.from("inventory_movements").insert({
      business_id: ctx.businessId,
      branch_id: ctx.branchId,
      warehouse_id: ctx.warehouseId,
      item_type: "product",
      product_id: prodId,
      movement_type: "sale_deduction",
      quantity_delta: -qtyToDeduct,
      unit_cost_usd: cost,
      balance_after: next,
      reference_type: "sale",
      reference_id: saleRow.id,
      notes: `Venta ${saleNumber}`,
      is_demo: false,
      created_by: ctx.userId || null,
    });
  }

  await ctx.db.from("payments").insert({
    business_id: ctx.businessId,
    branch_id: ctx.branchId,
    sale_id: saleRow.id,
    cash_session_id: ctx.openSession.id,
    payment_method_id: chosenMethod.id,
    financial_account_id: chosenMethod.default_account_id,
    currency: chosenMethod.currency,
    amount_original: payAmountOriginal,
    exchange_rate_used: ctx.rate,
    amount_usd_equivalent: totalUsd,
    amount_ves_equivalent: totalVes,
    reference_code: reference || null,
    is_demo: false,
  });

  if (chosenMethod.default_account_id) {
    const [{ data: acc }, { data: finCat }] = await Promise.all([
      ctx.db.from("financial_accounts").select("current_balance").eq("id", chosenMethod.default_account_id).maybeSingle(),
      ctx.db.from("financial_categories").select("id").eq("business_id", ctx.businessId).eq("code", "pos_sales").limit(1).maybeSingle(),
    ]);
    if (acc) {
      await ctx.db
        .from("financial_accounts")
        .update({ current_balance: Number(acc.current_balance) + payAmountOriginal, updated_at: new Date().toISOString() })
        .eq("id", chosenMethod.default_account_id);
    }
    await ctx.db.from("financial_movements").insert({
      business_id: ctx.businessId,
      branch_id: ctx.branchId,
      account_id: chosenMethod.default_account_id,
      category_id: finCat?.id ?? null,
      cash_session_id: ctx.openSession.id,
      movement_type: "income",
      affects_pnl: true,
      currency: chosenMethod.currency,
      amount_original: payAmountOriginal,
      exchange_rate_used: ctx.rate,
      amount_usd: totalUsd,
      amount_ves: totalVes,
      reference_type: "sale",
      reference_id: saleRow.id,
      description: `Venta ${saleNumber} (${chosenMethod.name})`,
      is_demo: false,
      created_by: ctx.userId || null,
    });
  }

  return {
    ok: true,
    mutated: true,
    summary: `Venta ${saleNumber} registrada (${formatUSD(totalUsd)})`,
    data: { saleNumber, totalUsd, totalVes, taxUsd, paymentMethod: chosenMethod.name },
  };
}

/* ---------- 12 & 13. Cash Register ---------- */

async function handleGetCashStatus(ctx: AgentExecutionContext): Promise<ToolRunResult> {
  const session = ctx.openSession;
  if (!session) {
    const { data: recentClosed } = await ctx.db
      .from("cash_sessions")
      .select("opened_at, closed_at, expected_usd, counted_usd, difference_usd, expected_ves, counted_ves, difference_ves")
      .eq("business_id", ctx.businessId)
      .eq("branch_id", ctx.branchId)
      .eq("status", "closed")
      .order("closed_at", { ascending: false })
      .limit(5);
    return {
      ok: true,
      summary: "Caja cerrada",
      data: { open: false, recentClosed: recentClosed ?? [] },
    };
  }

  const { data: payments } = await ctx.db
    .from("payments")
    .select("amount_original, amount_usd_equivalent, currency, payment_methods(name, is_cash), sales!inner(status)")
    .eq("cash_session_id", session.id)
    .eq("sales.status", "completed");

  const byMethod = new Map<string, { name: string; currency: string; amount: number; amountUsd: number; count: number; isCash: boolean }>();
  for (const p of (payments ?? []) as unknown as Array<{
    amount_original: number;
    amount_usd_equivalent: number;
    currency: string;
    payment_methods: { name: string; is_cash: boolean } | null;
  }>) {
    const name = p.payment_methods?.name ?? "Otro";
    const key = `${name}:${p.currency}`;
    const cur = byMethod.get(key) ?? {
      name,
      currency: p.currency,
      amount: 0,
      amountUsd: 0,
      count: 0,
      isCash: Boolean(p.payment_methods?.is_cash),
    };
    cur.amount = round2(cur.amount + Number(p.amount_original));
    cur.amountUsd = round2(cur.amountUsd + Number(p.amount_usd_equivalent));
    cur.count += 1;
    byMethod.set(key, cur);
  }
  const methods = [...byMethod.values()];
  const cashUsdIn = methods.filter((m) => m.isCash && m.currency === "USD").reduce((s, m) => s + m.amount, 0);
  const cashVesIn = methods.filter((m) => m.isCash && m.currency === "VES").reduce((s, m) => s + m.amount, 0);

  return {
    ok: true,
    summary: `Caja abierta · Esperado ${formatUSD(session.openingUsd + cashUsdIn)}`,
    data: {
      open: true,
      openedAt: session.openedAt,
      openingUsd: session.openingUsd,
      openingVes: session.openingVes,
      expectedCashUsd: round2(session.openingUsd + cashUsdIn),
      expectedCashVes: round2(session.openingVes + cashVesIn),
      totalsByMethod: methods,
    },
  };
}

async function handleManageCashSession(args: Record<string, unknown>, ctx: AgentExecutionContext): Promise<ToolRunResult> {
  const action = args.action;
  const usdAmount = Number(args.usdAmount);
  const vesAmount = Number(args.vesAmount);
  const notes = typeof args.notes === "string" ? args.notes.trim().slice(0, 300) : undefined;

  if (!Number.isFinite(usdAmount) || usdAmount < 0 || !Number.isFinite(vesAmount) || vesAmount < 0) {
    return { ok: false, summary: "Montos inválidos", error: "Los montos de caja deben ser cero o mayores." };
  }

  if (action === "open") {
    if (ctx.openSession) return { ok: false, summary: "Caja ya abierta", error: "Ya hay una caja abierta en esta sucursal." };
    let { data: register } = await ctx.db
      .from("cash_registers")
      .select("id")
      .eq("branch_id", ctx.branchId)
      .eq("is_active", true)
      .order("created_at")
      .limit(1)
      .maybeSingle();

    if (!register) {
      const created = await ctx.db
        .from("cash_registers")
        .insert({ business_id: ctx.businessId, branch_id: ctx.branchId, name: "Caja Principal" })
        .select("id")
        .single();
      if (created.error || !created.data) return { ok: false, summary: "Error creando caja", error: created.error?.message };
      register = created.data;
    }

    const { data: session, error } = await ctx.db
      .from("cash_sessions")
      .insert({
        business_id: ctx.businessId,
        branch_id: ctx.branchId,
        cash_register_id: register.id,
        opened_by_user_id: ctx.userId || null,
        status: "open",
        opening_usd: usdAmount,
        opening_ves: vesAmount,
        expected_usd: usdAmount,
        expected_ves: vesAmount,
        exchange_rate_open: ctx.rate > 0 ? ctx.rate : 1,
        notes: notes || null,
      })
      .select("id, opened_at")
      .single();
    if (error || !session) return { ok: false, summary: "Error abriendo caja", error: error?.message };

    ctx.openSession = {
      id: session.id,
      cashRegisterId: register.id,
      openedAt: session.opened_at,
      openingUsd: usdAmount,
      openingVes: vesAmount,
    };

    return {
      ok: true,
      mutated: true,
      summary: `Caja abierta (${formatUSD(usdAmount)} + Bs ${vesAmount})`,
      data: { sessionId: session.id, openingUsd: usdAmount, openingVes: vesAmount },
    };
  }

  if (action === "close") {
    if (!ctx.openSession) return { ok: false, summary: "Caja cerrada", error: "No hay una caja abierta para cerrar." };

    if (ctx.mode === "session") {
      const { data, error } = await ctx.db.rpc("close_cash_session_atomic", {
        p_session_id: ctx.openSession.id,
        p_counted_usd: usdAmount,
        p_counted_ves: vesAmount,
        p_notes: notes || null,
      });
      if (error) return { ok: false, summary: "Error cerrando caja", error: error.message };
      const r = data as { expected_usd: number; expected_ves: number; difference_usd: number; difference_ves: number };
      ctx.openSession = null;
      return {
        ok: true,
        mutated: true,
        summary: `Caja cerrada · Dif. ${formatUSD(Number(r.difference_usd))}`,
        data: {
          expectedUsd: Number(r.expected_usd),
          expectedVes: Number(r.expected_ves),
          countedUsd: usdAmount,
          countedVes: vesAmount,
          diffUsd: Number(r.difference_usd),
          diffVes: Number(r.difference_ves),
        },
      };
    }

    // Modo API Key: replica close_cash_session_atomic.
    const statusRes = await handleGetCashStatus(ctx);
    const statusData = statusRes.data as { expectedCashUsd?: number; expectedCashVes?: number } | undefined;
    const expectedUsd = round2(statusData?.expectedCashUsd ?? ctx.openSession.openingUsd);
    const expectedVes = round2(statusData?.expectedCashVes ?? ctx.openSession.openingVes);
    const diffUsd = round2(usdAmount - expectedUsd);
    const diffVes = round2(vesAmount - expectedVes);

    const { error } = await ctx.db
      .from("cash_sessions")
      .update({
        status: "closed",
        closed_by_user_id: ctx.userId || null,
        expected_usd: expectedUsd,
        expected_ves: expectedVes,
        counted_usd: usdAmount,
        counted_ves: vesAmount,
        difference_usd: diffUsd,
        difference_ves: diffVes,
        exchange_rate_close: ctx.rate > 0 ? ctx.rate : 1,
        notes: notes || null,
        closed_at: new Date().toISOString(),
      })
      .eq("id", ctx.openSession.id);
    if (error) return { ok: false, summary: "Error cerrando caja", error: error.message };
    ctx.openSession = null;
    return {
      ok: true,
      mutated: true,
      summary: `Caja cerrada · Dif. ${formatUSD(diffUsd)}`,
      data: { expectedUsd, expectedVes, countedUsd: usdAmount, countedVes: vesAmount, diffUsd, diffVes },
    };
  }

  return { ok: false, summary: "Acción inválida", error: "action debe ser 'open' o 'close'." };
}

/* ---------- 14 & 15. Catalog Orders ---------- */

async function handleListCatalogOrders(args: Record<string, unknown>, ctx: AgentExecutionContext): Promise<ToolRunResult> {
  const statusFilter = typeof args.status === "string" ? args.status : "pending";
  const { data, error } = await ctx.db
    .from("notifications")
    .select("id, created_at, payload_json")
    .eq("business_id", ctx.businessId)
    .eq("type", "catalog_order")
    .order("created_at", { ascending: false })
    .limit(40);
  if (error) return { ok: false, summary: "Error consultando pedidos", error: error.message };

  const orders = (data ?? [])
    .map((r) => {
      const p = r.payload_json as Record<string, unknown> | null;
      if (!p || typeof p.orderCode !== "string") return null;
      const status = (p.status === "completed" || p.status === "cancelled" ? p.status : "pending") as CatalogOrderStatus;
      return {
        id: r.id,
        createdAt: r.created_at,
        orderCode: p.orderCode,
        status,
        customerName: p.customerName,
        customerPhone: p.customerPhone ?? null,
        deliveryType: p.deliveryType ?? "pickup",
        address: p.address ?? null,
        paymentMethod: p.paymentMethod ?? null,
        includeIva: Boolean(p.includeIva),
        totalUsd: Number(p.totalUsd) || 0,
        totalVes: Number(p.totalVes) || 0,
        items: p.items ?? [],
        notes: p.notes ?? null,
      };
    })
    .filter((o): o is NonNullable<typeof o> => o !== null)
    .filter((o) => statusFilter === "all" || o.status === statusFilter);

  return {
    ok: true,
    summary: `${orders.length} pedidos (${statusFilter})`,
    data: { count: orders.length, orders },
  };
}

async function handleUpdateCatalogOrderStatus(args: Record<string, unknown>, ctx: AgentExecutionContext): Promise<ToolRunResult> {
  const status = args.status;
  if (status !== "pending" && status !== "completed" && status !== "cancelled") {
    return { ok: false, summary: "Estado inválido", error: "status debe ser 'pending', 'completed' o 'cancelled'." };
  }
  const orderId = typeof args.orderId === "string" ? args.orderId.trim() : "";
  const orderCode = typeof args.orderCode === "string" ? args.orderCode.trim().toUpperCase() : "";

  const { data: rows } = await ctx.db
    .from("notifications")
    .select("id, payload_json")
    .eq("business_id", ctx.businessId)
    .eq("type", "catalog_order")
    .order("created_at", { ascending: false })
    .limit(60);

  const match = (rows ?? []).find((r) => {
    if (orderId && r.id === orderId) return true;
    const p = r.payload_json as { orderCode?: string } | null;
    return orderCode && typeof p?.orderCode === "string" && p.orderCode.toUpperCase() === orderCode;
  });

  if (!match) return { ok: false, summary: "Pedido no encontrado", error: "No encontré ese pedido del catálogo." };

  const prev = (match.payload_json && typeof match.payload_json === "object" ? match.payload_json : {}) as Record<string, unknown>;
  const { error } = await ctx.db
    .from("notifications")
    .update({ payload_json: { ...prev, status }, is_read: true })
    .eq("id", match.id)
    .eq("business_id", ctx.businessId);
  if (error) return { ok: false, summary: "Error actualizando pedido", error: error.message };

  const code = typeof prev.orderCode === "string" ? prev.orderCode : match.id;
  return {
    ok: true,
    mutated: true,
    summary: `Pedido ${code} → ${status}`,
    data: { id: match.id, orderCode: code, status },
  };
}

/* ---------- 16. Configure Catalog ---------- */

async function handleConfigureCatalog(args: Record<string, unknown>, ctx: AgentExecutionContext): Promise<ToolRunResult> {
  const { data: existing } = await ctx.db
    .from("configurations")
    .select("id, value_json")
    .eq("business_id", ctx.businessId)
    .is("branch_id", null)
    .eq("key", PUBLIC_CATALOG_CONFIG_KEY)
    .maybeSingle();

  const current = parseCatalogConfig(existing?.value_json, ctx.businessPhone);
  const next = {
    enabled: typeof args.enabled === "boolean" ? args.enabled : current.enabled,
    whatsappPhone: typeof args.whatsappPhone === "string" ? args.whatsappPhone.trim() : current.whatsappPhone,
    welcomeMessage: typeof args.welcomeMessage === "string" ? args.welcomeMessage.trim().slice(0, 240) : current.welcomeMessage,
    showPricesVes: typeof args.showPricesVes === "boolean" ? args.showPricesVes : current.showPricesVes,
    hideOutOfStock: typeof args.hideOutOfStock === "boolean" ? args.hideOutOfStock : current.hideOutOfStock,
    allowOrders: typeof args.allowOrders === "boolean" ? args.allowOrders : current.allowOrders,
    showIvaOption: typeof args.showIvaOption === "boolean" ? args.showIvaOption : current.showIvaOption,
    includeCombos: typeof args.includeCombos === "boolean" ? args.includeCombos : current.includeCombos,
  };

  const hasChanges = Object.keys(args).length > 0;
  if (hasChanges) {
    if (existing) {
      const { error } = await ctx.db
        .from("configurations")
        .update({ value_json: next, updated_by: ctx.userId || null, updated_at: new Date().toISOString() })
        .eq("id", existing.id);
      if (error) return { ok: false, summary: "Error guardando catálogo", error: error.message };
    } else {
      const { error } = await ctx.db.from("configurations").insert({
        business_id: ctx.businessId,
        branch_id: null,
        key: PUBLIC_CATALOG_CONFIG_KEY,
        value_json: next,
        updated_by: ctx.userId || null,
      });
      if (error) return { ok: false, summary: "Error guardando catálogo", error: error.message };
    }
  }

  return {
    ok: true,
    mutated: hasChanges,
    summary: hasChanges
      ? `Catálogo ${next.enabled ? "activado" : "pausado"}`
      : `Catálogo ${next.enabled ? "activo" : "pausado"}`,
    data: { catalogPath: `/catalogo/${ctx.businessSlug}`, config: next },
  };
}

/* ---------- 17 & 18. Web UI Actions ---------- */

async function handleNavigateApp(args: Record<string, unknown>): Promise<ToolRunResult> {
  const path = args.path;
  if (
    path !== "/" &&
    path !== "/vender" &&
    path !== "/caja" &&
    path !== "/inventario" &&
    path !== "/catalogo" &&
    path !== "/equipo"
  ) {
    return { ok: false, summary: "Ruta inválida", error: "Ruta no soportada." };
  }
  return {
    ok: true,
    summary: `Abriendo ${path}`,
    data: { path },
    uiAction: { type: "navigate", path },
  };
}

async function handleLoadPosCart(args: Record<string, unknown>, ctx: AgentExecutionContext): Promise<ToolRunResult> {
  const orderCode = typeof args.orderCode === "string" ? args.orderCode.trim().toUpperCase() : "";
  let includeIva = Boolean(args.includeIva);
  const lines: Array<{ productId: string; qty: number }> = [];

  if (orderCode) {
    const { data: rows } = await ctx.db
      .from("notifications")
      .select("payload_json")
      .eq("business_id", ctx.businessId)
      .eq("type", "catalog_order")
      .order("created_at", { ascending: false })
      .limit(50);

    const foundOrder = (rows ?? []).find((r) => {
      const p = r.payload_json as { orderCode?: string } | null;
      return typeof p?.orderCode === "string" && p.orderCode.toUpperCase() === orderCode;
    });
    if (!foundOrder) return { ok: false, summary: "Pedido no encontrado", error: `No encontré el pedido ${orderCode}.` };
    const p = foundOrder.payload_json as { includeIva?: boolean; items?: Array<{ productId: string; quantity: number }> };
    includeIva = Boolean(p.includeIva);
    for (const it of p.items ?? []) {
      if (it.productId && it.quantity > 0) lines.push({ productId: it.productId, qty: it.quantity });
    }
  } else {
    const products = await loadActiveProducts(ctx.db, ctx.businessId);
    const rawItems = Array.isArray(args.items) ? args.items : [];
    for (const raw of rawItems) {
      if (!raw || typeof raw !== "object") continue;
      const obj = raw as Record<string, unknown>;
      const qty = Number(obj.quantity);
      if (!Number.isFinite(qty) || qty <= 0) continue;
      const found = findProductMatch(
        products,
        typeof obj.productId === "string" ? obj.productId : undefined,
        typeof obj.productName === "string" ? obj.productName : undefined
      );
      if (!found.product) return { ok: false, summary: "Producto no encontrado", error: found.error };
      lines.push({ productId: found.product.id, qty });
    }
  }

  if (lines.length === 0) return { ok: false, summary: "Sin productos", error: "No hubo productos válidos para cargar al carrito." };

  return {
    ok: true,
    summary: orderCode ? `Pedido ${orderCode} cargado en Vender` : `${lines.length} productos cargados en Vender`,
    data: { loadedCount: lines.length, includeIva },
    uiAction: {
      type: "load_pos_cart",
      businessId: ctx.businessId,
      lines,
      includeIva,
      discount: 0,
      navigateToPos: true,
    },
  };
}
