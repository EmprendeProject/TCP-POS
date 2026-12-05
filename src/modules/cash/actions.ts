"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createServerSupabaseClient } from "@/lib/supabase/server";

const openSessionSchema = z.object({
  businessId: z.string().uuid(),
  branchId: z.string().uuid(),
  cashRegisterId: z.string().uuid(),
  openingUsd: z.coerce.number().min(0),
  openingVes: z.coerce.number().min(0),
  notes: z.string().max(300).optional(),
});

export async function openCashSessionAction(input: z.infer<typeof openSessionSchema>) {
  const parsed = openSessionSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.errors[0]?.message ?? "Datos inválidos" };

  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "No autenticado" };

  const d = parsed.data;

  // Prevent opening two sessions on same register
  const { data: existing } = await supabase
    .from("cash_sessions")
    .select("id")
    .eq("cash_register_id", d.cashRegisterId)
    .eq("status", "open")
    .maybeSingle();

  if (existing) {
    return { error: "Esta caja ya tiene una sesión abierta." };
  }

  const { data: rateRow } = await supabase
    .from("exchange_rates")
    .select("rate")
    .eq("business_id", d.businessId)
    .eq("is_active", true)
    .order("effective_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  const { error } = await supabase.from("cash_sessions").insert({
    business_id: d.businessId,
    branch_id: d.branchId,
    cash_register_id: d.cashRegisterId,
    opened_by_user_id: user.id,
    status: "open",
    opening_usd: d.openingUsd,
    opening_ves: d.openingVes,
    expected_usd: d.openingUsd,
    expected_ves: d.openingVes,
    exchange_rate_open: Number(rateRow?.rate ?? 1),
    notes: d.notes?.trim() || null,
  });

  if (error) return { error: error.message };

  await supabase.from("audit_logs").insert({
    business_id: d.businessId,
    branch_id: d.branchId,
    actor_user_id: user.id,
    action: "cash_session_opened",
    entity_table: "cash_sessions",
    new_data_json: { opening_usd: d.openingUsd, opening_ves: d.openingVes },
  });

  revalidatePath("/finance/accounts");
  revalidatePath("/pos");
  revalidatePath("/", "layout");
  return { success: true };
}

export async function closeCashSessionAction(input: {
  sessionId: string;
  countedUsd: number;
  countedVes: number;
  notes?: string;
}) {
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase.rpc("close_cash_session_atomic", {
    p_session_id: input.sessionId,
    p_counted_usd: Number(input.countedUsd),
    p_counted_ves: Number(input.countedVes),
    p_notes: input.notes?.trim() || null,
  });

  if (error) return { error: error.message };
  revalidatePath("/finance/accounts");
  revalidatePath("/pos");
  revalidatePath("/", "layout");
  return { success: true, result: data };
}

const accountSchema = z.object({
  businessId: z.string().uuid(),
  branchId: z.string().uuid(),
  name: z.string().min(2, "Nombre requerido"),
  accountType: z.enum([
    "cash_usd",
    "cash_ves",
    "bank_ves",
    "pago_movil",
    "zelle",
    "binance",
    "pos_terminal",
    "other",
  ]),
  currency: z.enum(["USD", "VES"]),
  bankName: z.string().optional(),
  accountIdentifier: z.string().optional(),
  initialBalance: z.coerce.number().default(0),
});

export async function createFinancialAccountAction(input: z.infer<typeof accountSchema>) {
  const parsed = accountSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.errors[0]?.message ?? "Cuenta inválida" };

  const supabase = await createServerSupabaseClient();
  const d = parsed.data;

  const { error } = await supabase.from("financial_accounts").insert({
    business_id: d.businessId,
    branch_id: d.branchId,
    name: d.name.trim(),
    account_type: d.accountType,
    currency: d.currency,
    bank_name: d.bankName?.trim() || null,
    account_identifier: d.accountIdentifier?.trim() || null,
    current_balance: d.initialBalance,
  });

  if (error) return { error: error.message };
  revalidatePath("/finance/accounts");
  revalidatePath("/finance");
  return { success: true };
}

export async function transferAccountsAction(input: {
  businessId: string;
  branchId: string;
  fromAccountId: string;
  toAccountId: string;
  amountFrom: number;
  notes?: string;
}) {
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase.rpc("transfer_between_accounts_atomic", {
    p_business_id: input.businessId,
    p_branch_id: input.branchId,
    p_from_account_id: input.fromAccountId,
    p_to_account_id: input.toAccountId,
    p_amount_from: Number(input.amountFrom),
    p_notes: input.notes?.trim() || null,
  });

  if (error) return { error: error.message };
  revalidatePath("/finance/accounts");
  revalidatePath("/finance/movements");
  revalidatePath("/finance");
  return { success: true, result: data };
}

const movementSchema = z.object({
  businessId: z.string().uuid(),
  branchId: z.string().uuid(),
  accountId: z.string().uuid(),
  categoryId: z.string().uuid(),
  cashSessionId: z.string().uuid().nullable().optional(),
  movementType: z.enum(["income", "expense", "capital_in", "owner_draw"]),
  amountOriginal: z.coerce.number().positive("El monto debe ser mayor a cero"),
  description: z.string().min(2, "Ingresa una descripción"),
  expenseType: z.enum(["fixed", "variable", "operating"]).default("operating"),
});

export async function recordFinancialMovementAction(input: z.infer<typeof movementSchema>) {
  const parsed = movementSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.errors[0]?.message ?? "Movimiento inválido" };

  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "No autenticado" };

  const d = parsed.data;

  const [accRes, catRes, rateRes] = await Promise.all([
    supabase
      .from("financial_accounts")
      .select("id, currency, current_balance")
      .eq("id", d.accountId)
      .eq("business_id", d.businessId)
      .single(),
    supabase
      .from("financial_categories")
      .select("id, affects_pnl")
      .eq("id", d.categoryId)
      .eq("business_id", d.businessId)
      .single(),
    supabase
      .from("exchange_rates")
      .select("rate")
      .eq("business_id", d.businessId)
      .eq("is_active", true)
      .order("effective_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);

  if (!accRes.data || !catRes.data) return { error: "Cuenta o categoría no encontrada" };

  const rate = Number(rateRes.data?.rate ?? 1);
  const currency = accRes.data.currency as "USD" | "VES";
  const amountUsd =
    currency === "USD" ? d.amountOriginal : Number((d.amountOriginal / rate).toFixed(4));
  const amountVes =
    currency === "VES" ? d.amountOriginal : Number((d.amountOriginal * rate).toFixed(4));

  const isInflow = d.movementType === "income" || d.movementType === "capital_in";
  const affectsPnl =
    d.movementType === "capital_in" || d.movementType === "owner_draw"
      ? false
      : Boolean(catRes.data.affects_pnl);

  const newBalance = Number(accRes.data.current_balance) + (isInflow ? d.amountOriginal : -d.amountOriginal);

  const { error: accErr } = await supabase
    .from("financial_accounts")
    .update({ current_balance: newBalance, updated_at: new Date().toISOString() })
    .eq("id", d.accountId);

  if (accErr) return { error: accErr.message };

  const { error: movErr } = await supabase.from("financial_movements").insert({
    business_id: d.businessId,
    branch_id: d.branchId,
    account_id: d.accountId,
    category_id: d.categoryId,
    cash_session_id: d.cashSessionId || null,
    movement_type: d.movementType,
    affects_pnl: affectsPnl,
    currency,
    amount_original: d.amountOriginal,
    exchange_rate_used: rate,
    amount_usd: amountUsd,
    amount_ves: amountVes,
    reference_type: "manual",
    description: d.description.trim(),
    created_by: user.id,
  });

  if (movErr) return { error: movErr.message };

  if (d.movementType === "expense" && affectsPnl) {
    await supabase.from("expenses").insert({
      business_id: d.businessId,
      branch_id: d.branchId,
      category_id: d.categoryId,
      account_id: d.accountId,
      expense_type: d.expenseType,
      description: d.description.trim(),
      currency,
      amount_original: d.amountOriginal,
      exchange_rate_used: rate,
      amount_usd: amountUsd,
      amount_ves: amountVes,
      payment_status: "paid",
      created_by: user.id,
    });
  }

  revalidatePath("/finance/movements");
  revalidatePath("/finance/accounts");
  revalidatePath("/finance");
  revalidatePath("/");
  return { success: true };
}
