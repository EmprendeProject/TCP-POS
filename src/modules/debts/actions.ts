"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createServerSupabaseClient } from "@/lib/supabase/server";

const createDebtSchema = z.object({
  businessId: z.string().uuid(),
  branchId: z.string().uuid(),
  direction: z.enum(["receivable", "payable"]),
  counterpartyName: z.string().min(2, "Ingresa el nombre del cliente o proveedor").max(120),
  customerId: z.string().uuid().nullable().optional(),
  supplierId: z.string().uuid().nullable().optional(),
  totalUsd: z.coerce.number().positive("El monto debe ser mayor a cero"),
  initialPaidUsd: z.coerce.number().min(0).default(0),
  dueDate: z.string().optional(),
  notes: z.string().max(400).optional(),
});

export async function createDebtAction(input: z.infer<typeof createDebtSchema>) {
  const parsed = createDebtSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.errors[0]?.message ?? "Datos inválidos" };
  }

  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "No autenticado" };

  const d = parsed.data;
  if (d.initialPaidUsd > d.totalUsd) {
    return { error: "El abono inicial no puede superar el monto total." };
  }

  const todayIso = new Date().toISOString().slice(0, 10);
  const dueDateVal = d.dueDate?.trim() || null;

  let status: "open" | "partial" | "paid" | "overdue" = "open";
  if (d.initialPaidUsd >= d.totalUsd - 0.005) {
    status = "paid";
  } else if (d.initialPaidUsd > 0) {
    status = "partial";
  } else if (dueDateVal && dueDateVal < todayIso) {
    status = "overdue";
  }

  const { data: created, error } = await supabase
    .from("debts")
    .insert({
      business_id: d.businessId,
      branch_id: d.branchId,
      direction: d.direction,
      counterparty_name: d.counterpartyName.trim(),
      customer_id: d.direction === "receivable" ? d.customerId || null : null,
      supplier_id: d.direction === "payable" ? d.supplierId || null : null,
      reference_type: "manual",
      total_usd: d.totalUsd,
      paid_usd: d.initialPaidUsd,
      due_date: dueDateVal,
      status,
      notes: d.notes?.trim() || null,
    })
    .select("id")
    .single();

  if (error) return { error: error.message };

  await supabase.from("audit_logs").insert({
    business_id: d.businessId,
    branch_id: d.branchId,
    actor_user_id: user.id,
    action: "debt_created",
    entity_table: "debts",
    entity_id: created?.id ?? null,
    new_data_json: {
      direction: d.direction,
      counterparty_name: d.counterpartyName.trim(),
      total_usd: d.totalUsd,
      due_date: dueDateVal,
    },
  });

  revalidatePath("/finance/receivables");
  revalidatePath("/finance/payables");
  revalidatePath("/finance");
  revalidatePath("/");
  return { success: true };
}

const recordPaymentSchema = z.object({
  businessId: z.string().uuid(),
  branchId: z.string().uuid(),
  debtId: z.string().uuid(),
  accountId: z.string().uuid().nullable().optional(),
  cashSessionId: z.string().uuid().nullable().optional(),
  amountOriginal: z.coerce.number().positive("El abono debe ser mayor a cero"),
  note: z.string().max(300).optional(),
});

export async function recordDebtPaymentAction(
  input: z.infer<typeof recordPaymentSchema>
) {
  const parsed = recordPaymentSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.errors[0]?.message ?? "Abono inválido" };
  }

  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "No autenticado" };

  const d = parsed.data;

  const [debtRes, rateRes, accRes] = await Promise.all([
    supabase
      .from("debts")
      .select("id, direction, counterparty_name, total_usd, paid_usd, status, notes")
      .eq("id", d.debtId)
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
    d.accountId
      ? supabase
          .from("financial_accounts")
          .select("id, name, currency, current_balance")
          .eq("id", d.accountId)
          .eq("business_id", d.businessId)
          .single()
      : Promise.resolve({ data: null, error: null }),
  ]);

  if (!debtRes.data) return { error: "Deuda no encontrada" };
  if (d.accountId && !accRes.data) return { error: "Cuenta financiera no encontrada" };

  const debt = debtRes.data;
  const rate = Number(rateRes.data?.rate ?? 1);
  const currency: "USD" | "VES" =
    (accRes.data?.currency as "USD" | "VES" | undefined) ?? "USD";

  const amountUsd =
    currency === "USD"
      ? Number(d.amountOriginal.toFixed(4))
      : Number((d.amountOriginal / rate).toFixed(4));
  const amountVes =
    currency === "VES"
      ? Number(d.amountOriginal.toFixed(4))
      : Number((d.amountOriginal * rate).toFixed(4));

  const totalUsd = Number(debt.total_usd);
  const currentPaidUsd = Number(debt.paid_usd);
  const remainingUsd = Math.max(totalUsd - currentPaidUsd, 0);

  if (remainingUsd <= 0.005) {
    return { error: "Esta deuda ya está saldada por completo." };
  }
  if (amountUsd > remainingUsd + 0.05) {
    return {
      error: `El abono ($${amountUsd.toFixed(2)}) excede el saldo pendiente ($${remainingUsd.toFixed(2)}).`,
    };
  }

  const newPaidUsd = Math.min(Number((currentPaidUsd + amountUsd).toFixed(4)), totalUsd);
  const newRemaining = totalUsd - newPaidUsd;
  const nextStatus: "paid" | "partial" = newRemaining <= 0.01 ? "paid" : "partial";

  const { error: updErr } = await supabase
    .from("debts")
    .update({
      paid_usd: newPaidUsd,
      status: nextStatus,
    })
    .eq("id", debt.id)
    .eq("business_id", d.businessId);

  if (updErr) return { error: updErr.message };

  // Optionally impact financial account + Balance movements
  if (accRes.data) {
    const isReceivable = debt.direction === "receivable";
    const nextAccBalance =
      Number(accRes.data.current_balance) +
      (isReceivable ? d.amountOriginal : -d.amountOriginal);

    const { error: accUpdErr } = await supabase
      .from("financial_accounts")
      .update({
        current_balance: nextAccBalance,
        updated_at: new Date().toISOString(),
      })
      .eq("id", accRes.data.id)
      .eq("business_id", d.businessId);

    if (accUpdErr) return { error: accUpdErr.message };

    const { data: catRow } = await supabase
      .from("financial_categories")
      .select("id")
      .eq("business_id", d.businessId)
      .eq("movement_kind", isReceivable ? "operating_income" : "operating_expense")
      .limit(1)
      .maybeSingle();

    const descPrefix = isReceivable ? "Cobro deuda" : "Pago deuda";
    const description = d.note?.trim()
      ? `${descPrefix}: ${debt.counterparty_name} (${d.note.trim()})`
      : `${descPrefix}: ${debt.counterparty_name}`;

    await supabase.from("financial_movements").insert({
      business_id: d.businessId,
      branch_id: d.branchId,
      account_id: accRes.data.id,
      category_id: catRow?.id ?? null,
      cash_session_id: d.cashSessionId || null,
      movement_type: isReceivable ? "income" : "expense",
      affects_pnl: true,
      currency,
      amount_original: d.amountOriginal,
      exchange_rate_used: rate,
      amount_usd: amountUsd,
      amount_ves: amountVes,
      reference_type: "manual",
      reference_id: debt.id,
      description,
      created_by: user.id,
    });
  }

  await supabase.from("audit_logs").insert({
    business_id: d.businessId,
    branch_id: d.branchId,
    actor_user_id: user.id,
    action: "debt_payment_recorded",
    entity_table: "debts",
    entity_id: debt.id,
    new_data_json: {
      amount_original: d.amountOriginal,
      currency,
      amount_usd: amountUsd,
      account_id: d.accountId || null,
      new_status: nextStatus,
    },
  });

  revalidatePath("/finance/receivables");
  revalidatePath("/finance/payables");
  revalidatePath("/finance/movements");
  revalidatePath("/finance/accounts");
  revalidatePath("/finance");
  revalidatePath("/");
  return { success: true, newStatus: nextStatus };
}

export async function deleteDebtAction(input: {
  businessId: string;
  branchId: string;
  debtId: string;
}) {
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "No autenticado" };

  const { data: debt } = await supabase
    .from("debts")
    .select("id, paid_usd, counterparty_name")
    .eq("id", input.debtId)
    .eq("business_id", input.businessId)
    .single();

  if (!debt) return { error: "Registro no encontrado" };
  if (Number(debt.paid_usd) > 0) {
    return {
      error: "No se puede eliminar una deuda que ya tiene abonos registrados.",
    };
  }

  const { error } = await supabase
    .from("debts")
    .delete()
    .eq("id", input.debtId)
    .eq("business_id", input.businessId);

  if (error) return { error: error.message };

  await supabase.from("audit_logs").insert({
    business_id: input.businessId,
    branch_id: input.branchId,
    actor_user_id: user.id,
    action: "debt_deleted",
    entity_table: "debts",
    entity_id: input.debtId,
    old_data_json: { counterparty_name: debt.counterparty_name },
  });

  revalidatePath("/finance/receivables");
  revalidatePath("/finance/payables");
  revalidatePath("/finance");
  return { success: true };
}
