"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getAppContext } from "@/lib/context";
import { hasPermission } from "@/lib/permissions";
import { createServerSupabaseClient } from "@/lib/supabase/server";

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

const productSchema = z.object({
  name: z.string().trim().min(2, "Ingresa el nombre del producto.").max(120),
  category: z.string().trim().max(60).optional(),
  sku: z.string().trim().max(60).optional(),
  price: z.number().min(0, "El precio no puede ser negativo."),
  cost: z.number().min(0, "El costo no puede ser negativo."),
  minStock: z.number().min(0, "El stock mínimo no puede ser negativo."),
});

export type ProductInput = z.infer<typeof productSchema>;
type Result = { error?: string };

export async function createProductAction(input: ProductInput & { initialStock: number }): Promise<Result & { id?: string }> {
  const parsed = productSchema.extend({ initialStock: z.number().min(0, "El stock inicial no puede ser negativo.") }).safeParse(input);
  if (!parsed.success) return { error: parsed.error.errors[0]?.message };

  const ctx = await getAppContext();
  if (!hasPermission(ctx.permissions, "products.manage")) return { error: "No tienes permiso para crear productos." };
  if (!ctx.warehouseId) return { error: "Tu sucursal no tiene un almacén configurado." };
  const supabase = await createServerSupabaseClient();
  const d = parsed.data;

  try {
    const categoryId = await resolveCategory(supabase, ctx.businessId, d.category);
    const { data: product, error } = await supabase
      .from("products")
      .insert({
        business_id: ctx.businessId,
        category_id: categoryId,
        name: d.name,
        sku: d.sku || null,
        product_type: "simple",
        sale_price_usd: d.price,
        manual_cost_usd: d.cost,
        calculated_cost_usd: d.cost,
        has_recipe: false,
        track_inventory: true,
        min_stock: d.minStock,
        is_available: true,
        is_active: true,
      })
      .select("id")
      .single();
    if (error) return { error: error.message };

    if (d.initialStock > 0) {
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
      await supabase.from("inventories").upsert(
        {
          business_id: ctx.businessId,
          branch_id: ctx.branchId,
          warehouse_id: ctx.warehouseId,
          item_type: "product",
          product_id: product.id,
          quantity_on_hand: 0,
          min_stock: d.minStock,
          avg_unit_cost_usd: d.cost,
        },
        { onConflict: "warehouse_id,product_id" }
      );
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

  try {
    const { data: current } = await supabase
      .from("products")
      .select("has_recipe")
      .eq("id", d.id)
      .eq("business_id", ctx.businessId)
      .maybeSingle();
    if (!current) return { error: "Producto no encontrado." };

    const categoryId = await resolveCategory(supabase, ctx.businessId, d.category);
    const { error } = await supabase
      .from("products")
      .update({
        name: d.name,
        category_id: categoryId,
        sku: d.sku || null,
        sale_price_usd: d.price,
        min_stock: d.minStock,
        // El costo de productos con receta lo calcula la receta.
        ...(current.has_recipe ? {} : { manual_cost_usd: d.cost, calculated_cost_usd: d.cost }),
        updated_at: new Date().toISOString(),
      })
      .eq("id", d.id)
      .eq("business_id", ctx.businessId);
    if (error) return { error: error.message };

    if (ctx.warehouseId) {
      await supabase
        .from("inventories")
        .update({ min_stock: d.minStock })
        .eq("warehouse_id", ctx.warehouseId)
        .eq("product_id", d.id);
    }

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
    .select("id, has_recipe, track_inventory")
    .eq("id", d.productId)
    .eq("business_id", ctx.businessId)
    .maybeSingle();
  if (!product) return { error: "Producto no encontrado." };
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
