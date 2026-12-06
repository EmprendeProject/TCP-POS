"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getAppContext } from "@/lib/context";
import { hasPermission } from "@/lib/permissions";
import { createServerSupabaseClient } from "@/lib/supabase/server";

const openSchema = z.object({
  openingUsd: z.number().min(0, "El fondo en dólares no puede ser negativo."),
  openingVes: z.number().min(0, "El fondo en bolívares no puede ser negativo."),
  notes: z.string().trim().max(300).optional(),
});

export async function openCashAction(input: z.infer<typeof openSchema>): Promise<{ error?: string }> {
  const parsed = openSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.errors[0]?.message };

  const ctx = await getAppContext();
  if (!hasPermission(ctx.permissions, "cash.operate")) return { error: "No tienes permiso para operar caja." };
  if (ctx.openSession) return { error: "Ya hay una caja abierta en esta sucursal." };

  const supabase = await createServerSupabaseClient();

  // Caja registradora de la sucursal (se crea si no existe).
  let { data: register } = await supabase
    .from("cash_registers")
    .select("id")
    .eq("branch_id", ctx.branchId)
    .eq("is_active", true)
    .order("created_at")
    .limit(1)
    .maybeSingle();

  if (!register) {
    const created = await supabase
      .from("cash_registers")
      .insert({ business_id: ctx.businessId, branch_id: ctx.branchId, name: "Caja Principal" })
      .select("id")
      .single();
    if (created.error) return { error: created.error.message };
    register = created.data;
  }

  const d = parsed.data;
  const { data: session, error } = await supabase
    .from("cash_sessions")
    .insert({
      business_id: ctx.businessId,
      branch_id: ctx.branchId,
      cash_register_id: register.id,
      opened_by_user_id: ctx.userId,
      status: "open",
      opening_usd: d.openingUsd,
      opening_ves: d.openingVes,
      expected_usd: d.openingUsd,
      expected_ves: d.openingVes,
      exchange_rate_open: ctx.rate > 0 ? ctx.rate : 1,
      notes: d.notes || null,
    })
    .select("id")
    .single();
  if (error) return { error: error.message };

  await supabase.from("audit_logs").insert({
    business_id: ctx.businessId,
    branch_id: ctx.branchId,
    actor_user_id: ctx.userId,
    action: "cash_session_opened",
    entity_table: "cash_sessions",
    entity_id: session.id,
    new_data_json: { opening_usd: d.openingUsd, opening_ves: d.openingVes },
  });

  revalidatePath("/", "layout");
  return {};
}

const closeSchema = z.object({
  countedUsd: z.number().min(0, "El conteo en dólares no puede ser negativo."),
  countedVes: z.number().min(0, "El conteo en bolívares no puede ser negativo."),
  notes: z.string().trim().max(300).optional(),
});

export type CloseResult = {
  error?: string;
  result?: { expectedUsd: number; expectedVes: number; diffUsd: number; diffVes: number; countedUsd: number; countedVes: number };
};

export async function closeCashAction(input: z.infer<typeof closeSchema>): Promise<CloseResult> {
  const parsed = closeSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.errors[0]?.message };

  const ctx = await getAppContext();
  if (!hasPermission(ctx.permissions, "cash.operate")) return { error: "No tienes permiso para cerrar caja." };
  if (!ctx.openSession) return { error: "No hay una caja abierta." };

  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase.rpc("close_cash_session_atomic", {
    p_session_id: ctx.openSession.id,
    p_counted_usd: parsed.data.countedUsd,
    p_counted_ves: parsed.data.countedVes,
    p_notes: parsed.data.notes || null,
  });
  if (error) return { error: error.message };

  revalidatePath("/", "layout");
  const r = data as { expected_usd: number; expected_ves: number; difference_usd: number; difference_ves: number };
  return {
    result: {
      expectedUsd: Number(r.expected_usd),
      expectedVes: Number(r.expected_ves),
      diffUsd: Number(r.difference_usd),
      diffVes: Number(r.difference_ves),
      countedUsd: parsed.data.countedUsd,
      countedVes: parsed.data.countedVes,
    },
  };
}
