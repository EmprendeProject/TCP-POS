"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { normalize } from "@/features/pos/cart";
import { getAppContext } from "@/lib/context";
import { round2 } from "@/lib/format";
import { hasPermission } from "@/lib/permissions";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { isValidImageUrl } from "@/lib/supabase/storage";
import {
  MAX_BULK_ROWS,
  mapGridToBulkProducts,
  parseDelimitedText,
  type BulkParseResult,
} from "./bulk-parser";
import { readXlsxGrid } from "./xlsx-reader";

type Supabase = Awaited<ReturnType<typeof createServerSupabaseClient>>;

function slugify(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)+/g, "");
}

/** Busca la categoría por nombre o la crea. */
async function resolveCategory(supabase: Supabase, businessId: string, name?: string): Promise<string | null> {
  const clean = name?.trim();
  if (!clean) return null;
  const slug = slugify(clean) || "general";
  const { data: found } = await supabase
    .from("categories")
    .select("id")
    .eq("business_id", businessId)
    .eq("slug", slug)
    .maybeSingle();
  if (found) return found.id;
  const { data: created, error } = await supabase
    .from("categories")
    .insert({ business_id: businessId, name: clean, slug, color: "#CDEB7C", icon: "package" })
    .select("id")
    .single();
  if (error) throw new Error(error.message);
  return created.id;
}

const comboItemSchema = z.object({
  productId: z.string().uuid(),
  quantity: z.number().positive("La cantidad del producto en el combo debe ser mayor a cero.").max(10_000),
});

export type ComboItemInput = z.infer<typeof comboItemSchema>;

const productSchema = z.object({
  name: z.string().trim().min(2, "Ingresa el nombre del producto.").max(120),
  category: z.string().trim().max(60).optional(),
  sku: z.string().trim().max(60).optional(),
  imageUrl: z.string().trim().max(500_000).nullable().optional(),
  productType: z.enum(["simple", "combo"]).default("simple"),
  price: z.number().min(0, "El precio no puede ser negativo."),
  cost: z.number().min(0, "El costo no puede ser negativo."),
  minStock: z.number().min(0, "El stock mínimo no puede ser negativo."),
  comboItems: z.array(comboItemSchema).max(50).optional(),
});

export type ProductInput = z.infer<typeof productSchema>;
type Result = { error?: string };

/** Valida los componentes de un combo, consolida repetidos y calcula el costo real. */
async function prepareComboItems(
  supabase: Supabase,
  businessId: string,
  rawItems: ComboItemInput[] | undefined,
  selfProductId?: string
): Promise<{
  error?: string;
  items?: ComboItemInput[];
  computedCost?: number;
  untrackedIds?: string[];
}> {
  if (!rawItems || rawItems.length === 0) {
    return { error: "Agrega al menos un producto que conforme el combo." };
  }

  // Consolidar componentes repetidos sumando sus cantidades.
  const qtyById = new Map<string, number>();
  for (const item of rawItems) {
    if (selfProductId && item.productId === selfProductId) {
      return { error: "Un combo no puede incluirse a sí mismo." };
    }
    const nextQty = Math.round(((qtyById.get(item.productId) ?? 0) + item.quantity) * 10000) / 10000;
    qtyById.set(item.productId, nextQty);
  }

  const componentIds = [...qtyById.keys()];
  const { data: rows, error } = await supabase
    .from("products")
    .select("id, name, product_type, has_recipe, track_inventory, calculated_cost_usd, manual_cost_usd")
    .eq("business_id", businessId)
    .eq("is_active", true)
    .in("id", componentIds);
  if (error) return { error: error.message };

  const byId = new Map((rows ?? []).map((r) => [r.id, r]));
  let totalCost = 0;
  const untrackedIds: string[] = [];

  for (const id of componentIds) {
    const comp = byId.get(id);
    if (!comp) return { error: "Uno de los productos del combo no existe o fue archivado." };
    if (comp.product_type === "combo") {
      return { error: `“${comp.name}” es un combo; solo puedes agregar productos individuales.` };
    }
    const unitCost = Number(comp.calculated_cost_usd) || Number(comp.manual_cost_usd) || 0;
    totalCost += unitCost * (qtyById.get(id) ?? 0);
    if (!comp.has_recipe && !comp.track_inventory) {
      untrackedIds.push(comp.id);
    }
  }

  return {
    items: componentIds.map((productId) => ({ productId, quantity: qtyById.get(productId)! })),
    computedCost: round2(totalCost),
    untrackedIds,
  };
}

/** Busca combos activos que usen un producto como componente. */
async function findActiveParentCombos(
  supabase: Supabase,
  businessId: string,
  componentProductId: string
): Promise<string[]> {
  const { data: refs } = await supabase
    .from("combo_items")
    .select("combo_product_id")
    .eq("business_id", businessId)
    .eq("item_type", "product")
    .eq("component_product_id", componentProductId);
  const comboIds = [...new Set((refs ?? []).map((r) => r.combo_product_id))];
  if (comboIds.length === 0) return [];
  const { data: combos } = await supabase
    .from("products")
    .select("name")
    .eq("business_id", businessId)
    .eq("is_active", true)
    .eq("product_type", "combo")
    .in("id", comboIds);
  return (combos ?? []).map((c) => c.name);
}

export async function createProductAction(input: ProductInput & { initialStock: number }): Promise<Result & { id?: string }> {
  const parsed = productSchema.extend({ initialStock: z.number().min(0, "El stock inicial no puede ser negativo.") }).safeParse(input);
  if (!parsed.success) return { error: parsed.error.errors[0]?.message };

  const ctx = await getAppContext();
  if (!hasPermission(ctx.permissions, "products.manage")) return { error: "No tienes permiso para crear productos." };
  if (!ctx.warehouseId) return { error: "Tu sucursal no tiene un almacén configurado." };
  const supabase = await createServerSupabaseClient();
  const d = parsed.data;
  const cleanImage = d.imageUrl?.trim() || null;
  if (cleanImage && !isValidImageUrl(cleanImage)) return { error: "La foto del producto no es válida." };

  const isCombo = d.productType === "combo";
  let comboPrep: Awaited<ReturnType<typeof prepareComboItems>> | null = null;
  if (isCombo) {
    comboPrep = await prepareComboItems(supabase, ctx.businessId, d.comboItems);
    if (comboPrep.error || !comboPrep.items) return { error: comboPrep.error ?? "Componentes inválidos." };
  }

  try {
    const categoryId = await resolveCategory(supabase, ctx.businessId, d.category);
    const effectiveCost = isCombo ? (comboPrep?.computedCost ?? 0) : d.cost;

    const { data: product, error } = await supabase
      .from("products")
      .insert({
        business_id: ctx.businessId,
        category_id: categoryId,
        name: d.name,
        sku: d.sku || null,
        image_url: cleanImage,
        product_type: isCombo ? "combo" : "simple",
        sale_price_usd: d.price,
        manual_cost_usd: effectiveCost,
        calculated_cost_usd: effectiveCost,
        has_recipe: false,
        track_inventory: !isCombo,
        min_stock: isCombo ? 0 : d.minStock,
        is_available: true,
        is_active: true,
      })
      .select("id")
      .single();
    if (error) return { error: error.message };

    if (isCombo && comboPrep?.items) {
      const { error: ciErr } = await supabase.from("combo_items").insert(
        comboPrep.items.map((item) => ({
          business_id: ctx.businessId,
          combo_product_id: product.id,
          item_type: "product",
          component_product_id: item.productId,
          ingredient_id: null,
          quantity: item.quantity,
          exclude_component_packaging: true,
        }))
      );
      if (ciErr) {
        await supabase.from("products").delete().eq("id", product.id);
        return { error: `No se pudieron guardar los componentes del combo: ${ciErr.message}` };
      }

      if (comboPrep.untrackedIds && comboPrep.untrackedIds.length > 0) {
        await supabase
          .from("products")
          .update({ track_inventory: true })
          .eq("business_id", ctx.businessId)
          .in("id", comboPrep.untrackedIds);
      }

      await supabase.rpc("recalculate_recipe_and_product_costs", { p_business_id: ctx.businessId });
    } else if (d.initialStock > 0) {
      const { error: stockError } = await supabase.rpc("adjust_inventory_atomic", {
        p_business_id: ctx.businessId,
        p_branch_id: ctx.branchId,
        p_warehouse_id: ctx.warehouseId,
        p_item_type: "product",
        p_item_id: product.id,
        p_movement_type: d.cost > 0 ? "purchase_in" : "manual_in",
        p_input_qty: d.initialStock,
        p_use_purchase_unit: false,
        p_unit_cost_usd: d.cost > 0 ? d.cost : null,
        p_notes: "Stock inicial",
      });
      if (stockError) return { error: `Producto creado, pero no se pudo cargar el stock: ${stockError.message}` };
    } else {
      await supabase.from("inventories").insert({
        business_id: ctx.businessId,
        branch_id: ctx.branchId,
        warehouse_id: ctx.warehouseId,
        item_type: "product",
        product_id: product.id,
        quantity_on_hand: 0,
        min_stock: d.minStock,
        avg_unit_cost_usd: d.cost,
      });
    }

    revalidatePath("/", "layout");
    return { id: product.id };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "No se pudo crear el producto." };
  }
}

export async function updateProductAction(input: ProductInput & { id: string }): Promise<Result> {
  const parsed = productSchema.extend({ id: z.string().uuid() }).safeParse(input);
  if (!parsed.success) return { error: parsed.error.errors[0]?.message };

  const ctx = await getAppContext();
  if (!hasPermission(ctx.permissions, "products.manage")) return { error: "No tienes permiso para editar productos." };
  const supabase = await createServerSupabaseClient();
  const d = parsed.data;
  const cleanImage = d.imageUrl === undefined ? undefined : d.imageUrl?.trim() || null;
  if (cleanImage && !isValidImageUrl(cleanImage)) return { error: "La foto del producto no es válida." };

  try {
    const { data: current } = await supabase
      .from("products")
      .select("product_type, has_recipe, track_inventory")
      .eq("id", d.id)
      .eq("business_id", ctx.businessId)
      .maybeSingle();
    if (!current) return { error: "Producto no encontrado." };

    const isCombo = d.productType === "combo";
    let comboPrep: Awaited<ReturnType<typeof prepareComboItems>> | null = null;

    if (isCombo) {
      if (current.has_recipe) {
        return { error: "Un producto con receta propia no puede convertirse en combo desde aquí." };
      }
      if (current.product_type !== "combo") {
        const parents = await findActiveParentCombos(supabase, ctx.businessId, d.id);
        if (parents.length > 0) {
          return {
            error: `Este producto forma parte de ${parents.map((n) => `“${n}”`).join(", ")} y no puede convertirse en combo.`,
          };
        }
      }
      comboPrep = await prepareComboItems(supabase, ctx.businessId, d.comboItems, d.id);
      if (comboPrep.error || !comboPrep.items) return { error: comboPrep.error ?? "Componentes inválidos." };
    }

    const categoryId = await resolveCategory(supabase, ctx.businessId, d.category);
    const effectiveCost = isCombo ? (comboPrep?.computedCost ?? 0) : d.cost;

    const { error } = await supabase
      .from("products")
      .update({
        name: d.name,
        category_id: categoryId,
        sku: d.sku || null,
        ...(cleanImage !== undefined ? { image_url: cleanImage } : {}),
        product_type: isCombo ? "combo" : current.product_type === "variant" ? "variant" : "simple",
        track_inventory: isCombo ? false : !current.has_recipe,
        sale_price_usd: d.price,
        min_stock: isCombo ? 0 : d.minStock,
        // El costo de productos con receta lo calcula la receta.
        ...(current.has_recipe && !isCombo ? {} : { manual_cost_usd: effectiveCost, calculated_cost_usd: effectiveCost }),
        updated_at: new Date().toISOString(),
      })
      .eq("id", d.id)
      .eq("business_id", ctx.businessId);
    if (error) return { error: error.message };

    if (isCombo && comboPrep?.items) {
      await supabase
        .from("combo_items")
        .delete()
        .eq("business_id", ctx.businessId)
        .eq("combo_product_id", d.id)
        .eq("item_type", "product");

      const { error: ciErr } = await supabase.from("combo_items").insert(
        comboPrep.items.map((item) => ({
          business_id: ctx.businessId,
          combo_product_id: d.id,
          item_type: "product",
          component_product_id: item.productId,
          ingredient_id: null,
          quantity: item.quantity,
          exclude_component_packaging: true,
        }))
      );
      if (ciErr) return { error: `No se pudieron actualizar los componentes del combo: ${ciErr.message}` };

      if (comboPrep.untrackedIds && comboPrep.untrackedIds.length > 0) {
        await supabase
          .from("products")
          .update({ track_inventory: true })
          .eq("business_id", ctx.businessId)
          .in("id", comboPrep.untrackedIds);
      }
    } else {
      if (current.product_type === "combo") {
        await supabase
          .from("combo_items")
          .delete()
          .eq("business_id", ctx.businessId)
          .eq("combo_product_id", d.id);
      }
      if (ctx.warehouseId && !current.has_recipe) {
        const { data: existingInv } = await supabase
          .from("inventories")
          .select("id")
          .eq("warehouse_id", ctx.warehouseId)
          .eq("product_id", d.id)
          .maybeSingle();
        if (existingInv) {
          await supabase
            .from("inventories")
            .update({ min_stock: d.minStock })
            .eq("warehouse_id", ctx.warehouseId)
            .eq("product_id", d.id);
        } else {
          await supabase.from("inventories").insert({
            business_id: ctx.businessId,
            branch_id: ctx.branchId,
            warehouse_id: ctx.warehouseId,
            item_type: "product",
            product_id: d.id,
            quantity_on_hand: 0,
            min_stock: d.minStock,
            avg_unit_cost_usd: d.cost,
          });
        }
      }
    }

    await supabase.rpc("recalculate_recipe_and_product_costs", { p_business_id: ctx.businessId });
    revalidatePath("/", "layout");
    return {};
  } catch (err) {
    return { error: err instanceof Error ? err.message : "No se pudo guardar el producto." };
  }
}

export async function archiveProductAction(id: string): Promise<Result> {
  const ctx = await getAppContext();
  if (!hasPermission(ctx.permissions, "products.manage")) return { error: "No tienes permiso para archivar productos." };
  const supabase = await createServerSupabaseClient();

  const parents = await findActiveParentCombos(supabase, ctx.businessId, id);
  if (parents.length > 0) {
    return {
      error: `Este producto forma parte de ${parents.map((n) => `“${n}”`).join(", ")}. Quítalo del combo antes de archivarlo.`,
    };
  }

  const { error } = await supabase
    .from("products")
    .update({ is_active: false, updated_at: new Date().toISOString() })
    .eq("id", id)
    .eq("business_id", ctx.businessId);
  if (error) return { error: error.message };
  revalidatePath("/", "layout");
  return {};
}

const OUT_TYPES = { waste: "waste", damaged: "damaged", expired: "expired", other: "manual_out" } as const;

const moveSchema = z.object({
  productId: z.string().uuid(),
  kind: z.enum(["in", "out", "count"]),
  quantity: z.number().min(0, "La cantidad no puede ser negativa."),
  unitCost: z.number().min(0).optional(),
  reason: z.enum(["waste", "damaged", "expired", "other"]).optional(),
  note: z.string().trim().max(300).optional(),
});

export async function moveStockAction(input: z.infer<typeof moveSchema>): Promise<Result & { balance?: number }> {
  const parsed = moveSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.errors[0]?.message };
  const d = parsed.data;
  if (d.kind !== "count" && d.quantity <= 0) return { error: "Ingresa una cantidad mayor a cero." };

  const ctx = await getAppContext();
  if (!hasPermission(ctx.permissions, "inventory.adjust")) return { error: "No tienes permiso para mover stock." };
  if (!ctx.warehouseId) return { error: "Tu sucursal no tiene un almacén configurado." };
  const supabase = await createServerSupabaseClient();

  const { data: product } = await supabase
    .from("products")
    .select("id, product_type, has_recipe, track_inventory")
    .eq("id", d.productId)
    .eq("business_id", ctx.businessId)
    .maybeSingle();
  if (!product) return { error: "Producto no encontrado." };
  if (product.product_type === "combo") {
    return { error: "El stock de un combo se calcula desde sus productos. Ajusta el stock de cada producto." };
  }
  if (product.has_recipe) return { error: "Este producto descuenta insumos por receta; su stock no se ajusta aquí." };

  if (d.kind === "out") {
    const { data: inv } = await supabase
      .from("inventories")
      .select("quantity_on_hand")
      .eq("warehouse_id", ctx.warehouseId)
      .eq("product_id", d.productId)
      .maybeSingle();
    const onHand = Number(inv?.quantity_on_hand ?? 0);
    if (d.quantity > onHand) return { error: `Solo hay ${onHand} unidades disponibles.` };
  }

  if (!product.track_inventory) {
    await supabase.from("products").update({ track_inventory: true }).eq("id", d.productId);
  }

  const movementType =
    d.kind === "in"
      ? d.unitCost && d.unitCost > 0
        ? "purchase_in"
        : "manual_in"
      : d.kind === "out"
        ? OUT_TYPES[d.reason ?? "other"]
        : "physical_count";

  const { data, error } = await supabase.rpc("adjust_inventory_atomic", {
    p_business_id: ctx.businessId,
    p_branch_id: ctx.branchId,
    p_warehouse_id: ctx.warehouseId,
    p_item_type: "product",
    p_item_id: d.productId,
    p_movement_type: movementType,
    p_input_qty: d.quantity,
    p_use_purchase_unit: false,
    p_unit_cost_usd: d.kind === "in" && d.unitCost && d.unitCost > 0 ? d.unitCost : null,
    p_notes: d.note || null,
  });
  if (error) return { error: error.message };

  if (d.kind === "in" && d.unitCost && d.unitCost > 0) {
    await supabase.rpc("recalculate_recipe_and_product_costs", { p_business_id: ctx.businessId });
  }

  revalidatePath("/", "layout");
  return { balance: Number((data as { balance_after: number }).balance_after) };
}

export type Movement = {
  id: string;
  type: string;
  delta: number;
  balance: number;
  createdAt: string;
  notes: string | null;
};

export async function getMovementsAction(productId: string): Promise<{ error?: string; movements?: Movement[] }> {
  const ctx = await getAppContext();
  if (!hasPermission(ctx.permissions, "inventory.view")) return { error: "No tienes permiso para consultar inventario." };
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase
    .from("inventory_movements")
    .select("id, movement_type, quantity_delta, balance_after, created_at, notes")
    .eq("business_id", ctx.businessId)
    .eq("product_id", productId)
    .order("created_at", { ascending: false })
    .limit(15);
  if (error) return { error: error.message };
  return {
    movements: (data ?? []).map((m) => ({
      id: m.id,
      type: m.movement_type,
      delta: Number(m.quantity_delta),
      balance: Number(m.balance_after),
      createdAt: m.created_at,
      notes: m.notes,
    })),
  };
}

/* ---------- Importación masiva de inventario ---------- */

export async function parseBulkFileAction(formData: FormData): Promise<{ error?: string; result?: BulkParseResult }> {
  const ctx = await getAppContext();
  if (!hasPermission(ctx.permissions, "products.manage")) {
    return { error: "No tienes permiso para importar productos." };
  }

  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) {
    return { error: "Selecciona un archivo CSV o Excel (.xlsx)." };
  }
  if (file.size > 4 * 1024 * 1024) {
    return { error: "El archivo supera el límite de 4 MB." };
  }

  const name = file.name.toLowerCase();
  if (name.endsWith(".xls")) {
    return { error: "Formato .xls antiguo no soportado. Guárdalo en Excel como .xlsx o .csv." };
  }

  try {
    const buf = Buffer.from(await file.arrayBuffer());
    let grid: string[][];
    if (name.endsWith(".xlsx")) {
      grid = readXlsxGrid(buf);
    } else {
      // Decodifica UTF-8 estricto; si viene en Windows-1252 / Latin-1 (Excel antiguo), hace fallback limpio.
      let text: string;
      try {
        text = new TextDecoder("utf-8", { fatal: true }).decode(buf);
      } catch {
        text = new TextDecoder("latin1").decode(buf);
      }
      grid = parseDelimitedText(text);
    }

    const result = mapGridToBulkProducts(grid);
    if (result.rows.length === 0) {
      return { error: "El archivo no contiene filas de productos." };
    }
    return { result };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "No se pudo leer el archivo." };
  }
}

const bulkRowSchema = z.object({
  rowNumber: z.number().int().positive(),
  name: z.string().trim().min(2).max(120),
  category: z.string().trim().max(60).optional(),
  sku: z.string().trim().max(60).optional(),
  notes: z.string().trim().max(400).optional(),
  imageUrl: z.string().trim().max(1000).optional(),
  price: z.number().min(0),
  cost: z.number().min(0),
  stock: z.number().min(0).nullable(),
  minStock: z.number().min(0),
});

const bulkImportSchema = z.object({
  rows: z.array(bulkRowSchema).min(1, "No hay filas válidas para importar.").max(MAX_BULK_ROWS),
  onDuplicate: z.enum(["update", "skip"]).default("update"),
  existingStockMode: z.enum(["ignore", "add", "set"]).default("ignore"),
  finalize: z.boolean().default(true),
});

export type BulkImportSummary = {
  created: number;
  updated: number;
  skipped: number;
  failed: Array<{ rowNumber: number; name: string; error: string }>;
};

async function runPool<T>(items: T[], concurrency: number, worker: (item: T) => Promise<void>) {
  for (let i = 0; i < items.length; i += concurrency) {
    await Promise.all(items.slice(i, i + concurrency).map(worker));
  }
}

export async function bulkImportProductsAction(
  input: z.infer<typeof bulkImportSchema>
): Promise<{ error?: string; summary?: BulkImportSummary }> {
  const parsed = bulkImportSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.errors[0]?.message ?? "Datos de importación inválidos." };

  const ctx = await getAppContext();
  if (!hasPermission(ctx.permissions, "products.manage")) {
    return { error: "No tienes permiso para importar productos." };
  }
  if (!ctx.warehouseId) {
    return { error: "Tu sucursal no tiene un almacén configurado." };
  }
  const warehouseId = ctx.warehouseId;

  const { rows, onDuplicate, existingStockMode, finalize } = parsed.data;
  const needsAdjustPerm =
    (onDuplicate === "update" && existingStockMode !== "ignore") || rows.some((r) => r.stock !== null && r.stock > 0);
  if (needsAdjustPerm && !hasPermission(ctx.permissions, "inventory.adjust")) {
    return { error: "Necesitas permiso para mover stock para cargar cantidades iniciales o actualizar existencias." };
  }

  const supabase = await createServerSupabaseClient();
  const [{ data: existingProducts }, { data: existingCategories }] = await Promise.all([
    supabase
      .from("products")
      .select("id, name, sku, product_type, has_recipe, track_inventory")
      .eq("business_id", ctx.businessId)
      .eq("is_active", true),
    supabase.from("categories").select("id, slug").eq("business_id", ctx.businessId),
  ]);

  const bySku = new Map<string, { id: string; product_type: string; has_recipe: boolean; track_inventory: boolean }>();
  const byName = new Map<string, { id: string; product_type: string; has_recipe: boolean; track_inventory: boolean }>();
  for (const p of existingProducts ?? []) {
    const entry = { id: p.id, product_type: p.product_type, has_recipe: p.has_recipe, track_inventory: p.track_inventory };
    if (p.sku) bySku.set(p.sku.trim().toLowerCase(), entry);
    byName.set(normalize(p.name), entry);
  }

  // 1) Resolver y crear todas las categorías nuevas en un solo lote.
  const categoryBySlug = new Map<string, string>((existingCategories ?? []).map((c) => [c.slug, c.id]));
  const missingCats = new Map<string, string>();
  for (const row of rows) {
    const clean = row.category?.trim();
    if (!clean) continue;
    const slug = slugify(clean) || "general";
    if (!categoryBySlug.has(slug) && !missingCats.has(slug)) {
      missingCats.set(slug, clean);
    }
  }
  if (missingCats.size > 0) {
    const catPayloads = [...missingCats.entries()].map(([slug, name]) => ({
      business_id: ctx.businessId,
      name,
      slug,
      color: "#CDEB7C",
      icon: "package",
    }));
    const { data: createdCats } = await supabase.from("categories").insert(catPayloads).select("id, slug");
    if (createdCats) {
      for (const c of createdCats) categoryBySlug.set(c.slug, c.id);
    } else {
      // Fallback si alguna categoría existía por concurrencia.
      const { data: refreshed } = await supabase.from("categories").select("id, slug").eq("business_id", ctx.businessId);
      for (const c of refreshed ?? []) categoryBySlug.set(c.slug, c.id);
    }
  }

  const getCategoryId = (name?: string) => {
    const clean = name?.trim();
    if (!clean) return null;
    return categoryBySlug.get(slugify(clean) || "general") ?? null;
  };

  const summary: BulkImportSummary = { created: 0, updated: 0, skipped: 0, failed: [] };

  type RowItem = z.infer<typeof bulkRowSchema>;
  const toCreate: Array<{ row: RowItem; categoryId: string | null }> = [];
  const toUpdate: Array<{
    row: RowItem;
    categoryId: string | null;
    match: { id: string; product_type: string; has_recipe: boolean; track_inventory: boolean };
  }> = [];

  // Evitar duplicados dentro del mismo lote: la primera aparición crea, repetidas se omiten/actualizan.
  const seenNewName = new Set<string>();
  const seenNewSku = new Set<string>();

  for (const row of rows) {
    const skuKey = row.sku?.trim().toLowerCase();
    const nameKey = normalize(row.name);
    const match = (skuKey ? bySku.get(skuKey) : undefined) ?? byName.get(nameKey);
    const categoryId = getCategoryId(row.category);

    if (match) {
      if (onDuplicate === "skip") {
        summary.skipped += 1;
      } else {
        toUpdate.push({ row, categoryId, match });
      }
    } else if ((skuKey && seenNewSku.has(skuKey)) || seenNewName.has(nameKey)) {
      summary.skipped += 1;
    } else {
      if (skuKey) seenNewSku.add(skuKey);
      seenNewName.add(nameKey);
      toCreate.push({ row, categoryId });
    }
  }

  // 2) Creación masiva de productos nuevos en 1 sola consulta (con fallback fila a fila si algo falla).
  const createdWithMeta: Array<{ id: string; row: RowItem }> = [];
  if (toCreate.length > 0) {
    const payloads = toCreate.map(({ row, categoryId }) => ({
      business_id: ctx.businessId,
      category_id: categoryId,
      name: row.name,
      sku: row.sku || null,
      description: row.notes || null,
      image_url: row.imageUrl && isValidImageUrl(row.imageUrl) ? row.imageUrl : null,
      product_type: "simple",
      sale_price_usd: row.price,
      manual_cost_usd: row.cost,
      calculated_cost_usd: row.cost,
      has_recipe: false,
      track_inventory: true,
      min_stock: row.minStock,
      is_available: true,
      is_active: true,
    }));

    const { data: insertedBatch, error: batchErr } = await supabase.from("products").insert(payloads).select("id");

    if (!batchErr && insertedBatch && insertedBatch.length === toCreate.length) {
      for (let i = 0; i < toCreate.length; i++) {
        createdWithMeta.push({ id: insertedBatch[i].id, row: toCreate[i].row });
      }
    } else {
      // Fallback individual para aislar cualquier fila con error (p. ej. SKU duplicado).
      for (let i = 0; i < toCreate.length; i++) {
        const { data: single, error: singleErr } = await supabase
          .from("products")
          .insert(payloads[i])
          .select("id")
          .single();
        if (singleErr || !single) {
          summary.failed.push({
            rowNumber: toCreate[i].row.rowNumber,
            name: toCreate[i].row.name,
            error: singleErr?.message ?? "No se pudo crear el producto",
          });
        } else {
          createdWithMeta.push({ id: single.id, row: toCreate[i].row });
        }
      }
    }
  }

  // 3) Inicializar inventario de productos nuevos: lote directo para stock=0 y RPC en paralelo para stock>0.
  const zeroStockNew = createdWithMeta.filter(({ row }) => row.stock === null || row.stock <= 0);
  const positiveStockNew = createdWithMeta.filter(({ row }) => row.stock !== null && row.stock > 0);

  if (zeroStockNew.length > 0) {
    await supabase.from("inventories").insert(
      zeroStockNew.map(({ id, row }) => ({
        business_id: ctx.businessId,
        branch_id: ctx.branchId,
        warehouse_id: warehouseId,
        item_type: "product",
        product_id: id,
        quantity_on_hand: 0,
        min_stock: row.minStock,
        avg_unit_cost_usd: row.cost,
      }))
    );
    summary.created += zeroStockNew.length;
  }

  await runPool(positiveStockNew, 6, async ({ id, row }) => {
    const { error: stockErr } = await supabase.rpc("adjust_inventory_atomic", {
      p_business_id: ctx.businessId,
      p_branch_id: ctx.branchId,
      p_warehouse_id: warehouseId,
      p_item_type: "product",
      p_item_id: id,
      p_movement_type: row.cost > 0 ? "purchase_in" : "manual_in",
      p_input_qty: row.stock!,
      p_use_purchase_unit: false,
      p_unit_cost_usd: row.cost > 0 ? row.cost : null,
      p_notes: "Stock inicial (importación masiva)",
    });
    if (stockErr) {
      summary.failed.push({
        rowNumber: row.rowNumber,
        name: row.name,
        error: `Producto creado, error cargando stock: ${stockErr.message}`,
      });
    } else {
      summary.created += 1;
    }
  });

  // 4) Actualizar productos existentes en paralelo (pool de 6).
  await runPool(toUpdate, 6, async ({ row, categoryId, match }) => {
    const isCombo = match.product_type === "combo";
    const updatePatch: Record<string, unknown> = {
      name: row.name,
      sale_price_usd: row.price,
      ...(isCombo ? {} : { min_stock: row.minStock }),
      updated_at: new Date().toISOString(),
    };
    if (categoryId) updatePatch.category_id = categoryId;
    if (row.sku) updatePatch.sku = row.sku;
    if (row.notes !== undefined) updatePatch.description = row.notes || null;
    if (row.imageUrl && isValidImageUrl(row.imageUrl)) updatePatch.image_url = row.imageUrl;
    if (!match.has_recipe && !isCombo) {
      updatePatch.manual_cost_usd = row.cost;
      updatePatch.calculated_cost_usd = row.cost;
    }

    const { error: updErr } = await supabase
      .from("products")
      .update(updatePatch)
      .eq("id", match.id)
      .eq("business_id", ctx.businessId);
    if (updErr) {
      summary.failed.push({ rowNumber: row.rowNumber, name: row.name, error: updErr.message });
      return;
    }

    if (!isCombo) {
      await supabase
        .from("inventories")
        .update({ min_stock: row.minStock })
        .eq("warehouse_id", warehouseId)
        .eq("product_id", match.id);
    }

    if (!match.has_recipe && !isCombo && row.stock !== null && existingStockMode !== "ignore") {
      if (!match.track_inventory) {
        await supabase.from("products").update({ track_inventory: true }).eq("id", match.id);
      }
      if (existingStockMode === "set" || row.stock > 0) {
        const movementType =
          existingStockMode === "set" ? "physical_count" : row.cost > 0 ? "purchase_in" : "manual_in";
        const { error: stockErr } = await supabase.rpc("adjust_inventory_atomic", {
          p_business_id: ctx.businessId,
          p_branch_id: ctx.branchId,
          p_warehouse_id: warehouseId,
          p_item_type: "product",
          p_item_id: match.id,
          p_movement_type: movementType,
          p_input_qty: row.stock,
          p_use_purchase_unit: false,
          p_unit_cost_usd: existingStockMode === "add" && row.cost > 0 ? row.cost : null,
          p_notes: existingStockMode === "set" ? "Conteo por importación masiva" : "Entrada por importación masiva",
        });
        if (stockErr) {
          summary.failed.push({ rowNumber: row.rowNumber, name: row.name, error: stockErr.message });
          return;
        }
      }
    }

    summary.updated += 1;
  });

  if (finalize) {
    if (summary.updated > 0) {
      await supabase.rpc("recalculate_recipe_and_product_costs", { p_business_id: ctx.businessId });
    }
    await supabase.from("audit_logs").insert({
      business_id: ctx.businessId,
      branch_id: ctx.branchId,
      actor_user_id: ctx.userId,
      action: "inventory_bulk_import",
      entity_table: "products",
      new_data_json: {
        created: summary.created,
        updated: summary.updated,
        skipped: summary.skipped,
        failed: summary.failed.length,
      },
    });
    revalidatePath("/", "layout");
  }

  return { summary };
}
