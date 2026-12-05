import { format, startOfDay, startOfMonth, subDays } from "date-fns";
import { es } from "date-fns/locale";
import { getAppContext } from "@/lib/auth/context";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import {
  MovementsView,
  type BalanceEntryItem,
  type FinAccountOpt,
  type FinCategoryOpt,
} from "@/modules/cash/movements-view";

export const dynamic = "force-dynamic";

export default async function MovementsPage({
  searchParams,
}: {
  searchParams: Promise<{ range?: string }>;
}) {
  const sp = await searchParams;
  const ctx = await getAppContext();
  const supabase = await createServerSupabaseClient();

  const range = sp.range || "month";
  const now = new Date();
  let startIso: string | null = startOfMonth(now).toISOString();
  if (range === "today") startIso = startOfDay(now).toISOString();
  else if (range === "7d") startIso = subDays(startOfDay(now), 6).toISOString();
  else if (range === "all") startIso = null;

  let salesQuery = supabase
    .from("sales")
    .select(
      "id, sale_number, status, total_usd, total_ves, created_at, sale_items(product_name_snapshot, quantity), payments(payment_method:payment_methods(name))"
    )
    .eq("business_id", ctx.business.id)
    .in("status", ["completed", "pending"])
    .order("created_at", { ascending: false })
    .limit(120);

  let movQuery = supabase
    .from("financial_movements")
    .select(
      "id, movement_type, affects_pnl, currency, amount_original, amount_usd, amount_ves, reference_type, description, occurred_at, account:financial_accounts(name), category:financial_categories(name)"
    )
    .eq("business_id", ctx.business.id)
    .neq("reference_type", "sale")
    .order("occurred_at", { ascending: false })
    .limit(120);

  if (startIso) {
    salesQuery = salesQuery.gte("created_at", startIso);
    movQuery = movQuery.gte("occurred_at", startIso);
  }

  const [salesRes, movRes, catRes, accRes] = await Promise.all([
    salesQuery,
    movQuery,
    supabase
      .from("financial_categories")
      .select("id, code, name, movement_kind, affects_pnl")
      .eq("business_id", ctx.business.id)
      .order("name", { ascending: true }),
    supabase
      .from("financial_accounts")
      .select("id, name, currency")
      .eq("business_id", ctx.business.id)
      .eq("is_active", true)
      .order("name", { ascending: true }),
  ]);

  const entries: BalanceEntryItem[] = [];

  // Map real POS sales with concise product summary ("5 Combo hot dog 40...")
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  for (const s of (salesRes.data ?? []) as any[]) {
    const itemsLabel = (s.sale_items ?? [])
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      .map((i: any) => `${Number(i.quantity)} ${i.product_name_snapshot}`)
      .join(", ");
    const pmNames = Array.from(
      new Set(
        (s.payments ?? [])
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          .map((p: any) => p.payment_method?.name)
          .filter(Boolean)
      )
    ).join(" + ");

    entries.push({
      id: `sale-${s.id}`,
      saleId: s.id,
      kind: "income",
      source: "sale",
      title: itemsLabel || `Venta ${s.sale_number}`,
      subtitle: s.sale_number,
      paymentLabel: pmNames || "Por cobrar",
      statusLabel: s.status === "completed" ? "Pagado" : "Pendiente",
      affectsPnl: true,
      currency: "USD",
      amountOriginal: Number(s.total_usd ?? 0),
      amountUsd: Number(s.total_usd ?? 0),
      amountVes: Number(s.total_ves ?? 0),
      occurredAt: s.created_at,
    });
  }

  // Map non-sale financial movements (expenses, manual income, payroll, etc.)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  for (const m of (movRes.data ?? []) as any[]) {
    if (m.reference_type === "sale_cancel") continue;
    const isIncome = ["income", "transfer_in", "capital_in"].includes(
      m.movement_type
    );
    entries.push({
      id: `mov-${m.id}`,
      kind: isIncome ? "income" : "expense",
      source: "movement",
      title: m.description,
      subtitle: m.category?.name ?? m.movement_type,
      paymentLabel: m.account?.name ?? "Cuenta",
      statusLabel: isIncome ? "Recibido" : "Pagado",
      affectsPnl: Boolean(m.affects_pnl),
      currency: m.currency,
      amountOriginal: Number(m.amount_original ?? 0),
      amountUsd: Number(m.amount_usd ?? 0),
      amountVes: Number(m.amount_ves ?? 0),
      occurredAt: m.occurred_at,
    });
  }

  entries.sort(
    (a, b) => new Date(b.occurredAt).getTime() - new Date(a.occurredAt).getTime()
  );

  const monthStartLabel = format(startOfMonth(now), "MMM 1", { locale: es });
  const todayLabel = format(now, "MMM d", { locale: es });

  return (
    <MovementsView
      businessId={ctx.business.id}
      branchId={ctx.branch.id}
      openCashSessionId={ctx.openCashSession?.id ?? null}
      exchangeRate={ctx.exchangeRate.rate}
      range={range}
      rangeLabel={`${monthStartLabel} - ${todayLabel}`}
      entries={entries}
      categories={(catRes.data ?? []) as FinCategoryOpt[]}
      accounts={(accRes.data ?? []) as FinAccountOpt[]}
    />
  );
}
