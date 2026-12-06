import type { AppContext, OpenSession } from "@/lib/context";
import { round2 } from "@/lib/format";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export type MethodTotal = {
  id: string;
  name: string;
  currency: "USD" | "VES";
  isCash: boolean;
  amount: number;
  amountUsd: number;
  count: number;
};

export type SessionSale = {
  id: string;
  number: string;
  createdAt: string;
  totalUsd: number;
  status: string;
  methods: string[];
};

export type ClosedSession = {
  id: string;
  openedAt: string;
  closedAt: string | null;
  expectedUsd: number;
  expectedVes: number;
  countedUsd: number;
  countedVes: number;
  diffUsd: number;
  diffVes: number;
};

export type CashData = {
  session: OpenSession | null;
  registerName: string | null;
  salesCount: number;
  salesTotalUsd: number;
  salesTotalVes: number;
  methods: MethodTotal[];
  expectedUsd: number;
  expectedVes: number;
  sales: SessionSale[];
  history: ClosedSession[];
};

type PaymentRow = {
  amount_original: number;
  amount_usd_equivalent: number;
  payment_methods: { id: string; name: string; currency: "USD" | "VES"; is_cash: boolean; sort_order: number } | null;
};

type SaleRow = {
  id: string;
  sale_number: string;
  created_at: string;
  total_usd: number;
  total_ves: number;
  status: string;
  payments: Array<{ payment_methods: { name: string } | null }> | null;
};

type SessionRow = {
  id: string;
  opened_at: string;
  closed_at: string | null;
  expected_usd: number;
  expected_ves: number;
  counted_usd: number | null;
  counted_ves: number | null;
  difference_usd: number | null;
  difference_ves: number | null;
};

export async function getCashData(ctx: AppContext): Promise<CashData> {
  const supabase = await createServerSupabaseClient();
  const session = ctx.openSession;

  const historyPromise = supabase
    .from("cash_sessions")
    .select("id, opened_at, closed_at, expected_usd, expected_ves, counted_usd, counted_ves, difference_usd, difference_ves")
    .eq("business_id", ctx.businessId)
    .eq("branch_id", ctx.branchId)
    .eq("status", "closed")
    .order("closed_at", { ascending: false })
    .limit(8);

  const empty = {
    registerName: null,
    salesCount: 0,
    salesTotalUsd: 0,
    salesTotalVes: 0,
    methods: [],
    expectedUsd: 0,
    expectedVes: 0,
    sales: [],
  };

  if (!session) {
    const { data } = await historyPromise;
    return { session: null, ...empty, history: mapHistory(data as SessionRow[] | null) };
  }

  const [historyRes, registerRes, paymentsRes, salesRes] = await Promise.all([
    historyPromise,
    supabase.from("cash_registers").select("name").eq("id", session.cashRegisterId).maybeSingle(),
    supabase
      .from("payments")
      .select("amount_original, amount_usd_equivalent, payment_methods(id, name, currency, is_cash, sort_order), sales!inner(status)")
      .eq("cash_session_id", session.id)
      .eq("sales.status", "completed"),
    supabase
      .from("sales")
      .select("id, sale_number, created_at, total_usd, total_ves, status, payments(payment_methods(name))")
      .eq("cash_session_id", session.id)
      .order("created_at", { ascending: false }),
  ]);

  const byMethod = new Map<string, MethodTotal & { sort: number }>();
  for (const p of (paymentsRes.data ?? []) as unknown as PaymentRow[]) {
    const m = p.payment_methods;
    if (!m) continue;
    const current = byMethod.get(m.id) ?? {
      id: m.id,
      name: m.name,
      currency: m.currency,
      isCash: m.is_cash,
      amount: 0,
      amountUsd: 0,
      count: 0,
      sort: m.sort_order,
    };
    current.amount += Number(p.amount_original);
    current.amountUsd += Number(p.amount_usd_equivalent);
    current.count += 1;
    byMethod.set(m.id, current);
  }
  const methods = [...byMethod.values()]
    .sort((a, b) => a.sort - b.sort)
    .map(({ sort: _sort, ...m }) => ({ ...m, amount: round2(m.amount), amountUsd: round2(m.amountUsd) }));

  const cashIn = (currency: "USD" | "VES") =>
    methods.filter((m) => m.isCash && m.currency === currency).reduce((s, m) => s + m.amount, 0);

  const saleRows = (salesRes.data ?? []) as unknown as SaleRow[];
  const completed = saleRows.filter((s) => s.status === "completed");

  return {
    session,
    registerName: registerRes.data?.name ?? null,
    salesCount: completed.length,
    salesTotalUsd: round2(completed.reduce((s, r) => s + Number(r.total_usd), 0)),
    salesTotalVes: round2(completed.reduce((s, r) => s + Number(r.total_ves), 0)),
    methods,
    expectedUsd: round2(session.openingUsd + cashIn("USD")),
    expectedVes: round2(session.openingVes + cashIn("VES")),
    sales: saleRows.slice(0, 30).map((s) => ({
      id: s.id,
      number: s.sale_number,
      createdAt: s.created_at,
      totalUsd: Number(s.total_usd),
      status: s.status,
      methods: [...new Set((s.payments ?? []).map((p) => p.payment_methods?.name).filter((n): n is string => !!n))],
    })),
    history: mapHistory(historyRes.data as SessionRow[] | null),
  };
}

function mapHistory(rows: SessionRow[] | null): ClosedSession[] {
  return (rows ?? []).map((r) => ({
      id: r.id,
      openedAt: r.opened_at,
      closedAt: r.closed_at,
      expectedUsd: Number(r.expected_usd),
      expectedVes: Number(r.expected_ves),
      countedUsd: Number(r.counted_usd ?? 0),
      countedVes: Number(r.counted_ves ?? 0),
      diffUsd: Number(r.difference_usd ?? 0),
      diffVes: Number(r.difference_ves ?? 0),
  }));
}
