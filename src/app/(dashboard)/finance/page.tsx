import Link from "next/link";
import { startOfMonth } from "date-fns";
import { getAppContext } from "@/lib/auth/context";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { formatUSD, formatVES, usdToVes, vesToUsd } from "@/lib/currency";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";

export const dynamic = "force-dynamic";

export default async function FinanceSummaryPage() {
  const ctx = await getAppContext();
  const supabase = await createServerSupabaseClient();
  const monthStart = startOfMonth(new Date()).toISOString();

  const [salesRes, expRes, movRes, accRes] = await Promise.all([
    supabase
      .from("sales")
      .select("subtotal_usd, discount_usd, channel_commission_usd, total_usd, total_cost_usd, gross_profit_usd")
      .eq("business_id", ctx.business.id)
      .eq("status", "completed")
      .gte("created_at", monthStart),
    supabase
      .from("expenses")
      .select("expense_type, amount_usd")
      .eq("business_id", ctx.business.id)
      .gte("incurred_at", monthStart),
    supabase
      .from("financial_movements")
      .select("movement_type, affects_pnl, amount_usd")
      .eq("business_id", ctx.business.id)
      .gte("occurred_at", monthStart),
    supabase
      .from("financial_accounts")
      .select("currency, current_balance")
      .eq("business_id", ctx.business.id)
      .eq("is_active", true),
  ]);

  const revenueUsd = (salesRes.data ?? []).reduce(
    (s, r) => s + Number(r.subtotal_usd ?? 0) - Number(r.discount_usd ?? 0),
    0
  );
  const cogsUsd = (salesRes.data ?? []).reduce(
    (s, r) => s + Number(r.total_cost_usd ?? 0),
    0
  );
  const commissionsUsd = (salesRes.data ?? []).reduce(
    (s, r) => s + Number(r.channel_commission_usd ?? 0),
    0
  );
  const grossProfitUsd = revenueUsd - cogsUsd - commissionsUsd;

  const fixedExpUsd = (expRes.data ?? [])
    .filter((e) => e.expense_type === "fixed")
    .reduce((s, e) => s + Number(e.amount_usd ?? 0), 0);
  const variableExpUsd = (expRes.data ?? [])
    .filter((e) => e.expense_type === "variable")
    .reduce((s, e) => s + Number(e.amount_usd ?? 0), 0);
  const operatingExpUsd = (expRes.data ?? [])
    .filter((e) => e.expense_type === "operating")
    .reduce((s, e) => s + Number(e.amount_usd ?? 0), 0);

  const totalOpExpensesUsd = fixedExpUsd + variableExpUsd + operatingExpUsd;
  const operatingIncomeUsd = grossProfitUsd - totalOpExpensesUsd;

  const nonPnlTransfers = (movRes.data ?? [])
    .filter((m) => !m.affects_pnl)
    .reduce((s, m) => s + Number(m.amount_usd ?? 0), 0);

  const contributionMarginRatio =
    revenueUsd > 0 ? Math.max((revenueUsd - cogsUsd - commissionsUsd - variableExpUsd) / revenueUsd, 0) : 0;
  const breakEvenUsd =
    contributionMarginRatio > 0
      ? (fixedExpUsd + operatingExpUsd) / contributionMarginRatio
      : 0;

  const totalLiquidityUsd = (accRes.data ?? []).reduce((sum, a) => {
    const b = Number(a.current_balance ?? 0);
    return sum + (a.currency === "USD" ? b : vesToUsd(b, ctx.exchangeRate.rate));
  }, 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Resumen Financiero (Mes Actual)</h1>
          <p className="text-sm text-[var(--muted-foreground)]">
            Estado de resultados gerencial con separación estricta de transferencias internas y aportes de capital.
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" asChild>
            <Link href="/finance/accounts">Caja y bancos</Link>
          </Button>
          <Button asChild>
            <Link href="/finance/movements">Registrar movimiento</Link>
          </Button>
        </div>
      </div>

      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card>
          <CardContent className="p-5 space-y-1">
            <p className="text-xs text-[var(--muted-foreground)]">Ingresos por ventas</p>
            <p className="text-2xl font-bold tabular-nums">{formatUSD(revenueUsd)}</p>
            <p className="text-xs text-[var(--muted-foreground)] tabular-nums">
              {formatVES(usdToVes(revenueUsd, ctx.exchangeRate.rate))}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-5 space-y-1">
            <p className="text-xs text-[var(--muted-foreground)]">Resultado operativo neto</p>
            <p
              className={`text-2xl font-bold tabular-nums ${
                operatingIncomeUsd >= 0
                  ? "text-emerald-600 dark:text-emerald-400"
                  : "text-red-600 dark:text-red-400"
              }`}
            >
              {formatUSD(operatingIncomeUsd)}
            </p>
            <p className="text-xs text-[var(--muted-foreground)] tabular-nums">
              Margen neto:{" "}
              {revenueUsd > 0 ? `${((operatingIncomeUsd / revenueUsd) * 100).toFixed(1)}%` : "0%"}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-5 space-y-1">
            <p className="text-xs text-[var(--muted-foreground)]">Punto de equilibrio est.</p>
            <p className="text-2xl font-bold tabular-nums">{formatUSD(breakEvenUsd)}</p>
            <p className="text-xs text-[var(--muted-foreground)]">
              Ventas mensuales requeridas
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-5 space-y-1">
            <p className="text-xs text-[var(--muted-foreground)]">Liquidez consolidada</p>
            <p className="text-2xl font-bold tabular-nums text-[var(--brand)]">
              {formatUSD(totalLiquidityUsd)}
            </p>
            <p className="text-xs text-[var(--muted-foreground)]">Todas las cuentas USD + Bs.</p>
          </CardContent>
        </Card>
      </div>

      {/* Gerencial P&L Statement */}
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between gap-2">
            <div>
              <CardTitle>Estado de Resultados Gerencial (P&amp;L)</CardTitle>
              <CardDescription>
                Basado en costos históricos congelados al momento de cada venta.
              </CardDescription>
            </div>
            <Badge variant="outline">
              Movimientos no-P&amp;L excluidos: {formatUSD(nonPnlTransfers)}
            </Badge>
          </div>
        </CardHeader>
        <CardContent className="space-y-2.5 text-sm tabular-nums">
          <div className="flex justify-between py-2 border-b border-[var(--border)]">
            <span className="font-medium">(+) Ventas netas del mes</span>
            <span className="font-semibold">{formatUSD(revenueUsd)}</span>
          </div>
          <div className="flex justify-between py-2 border-b border-[var(--border)] text-[var(--muted-foreground)]">
            <span>(−) Costo de producción / mercancía vendida (COGS)</span>
            <span>-{formatUSD(cogsUsd)}</span>
          </div>
          <div className="flex justify-between py-2 border-b border-[var(--border)] text-[var(--muted-foreground)]">
            <span>(−) Comisiones de canales externos (ej. Yummy)</span>
            <span>-{formatUSD(commissionsUsd)}</span>
          </div>
          <div className="flex justify-between py-2.5 px-3 rounded-lg bg-[var(--muted)]/50 font-semibold">
            <span>(=) Ganancia Bruta</span>
            <span className="text-emerald-600 dark:text-emerald-400">
              {formatUSD(grossProfitUsd)}
            </span>
          </div>
          <div className="flex justify-between py-2 border-b border-[var(--border)] text-[var(--muted-foreground)]">
            <span>(−) Gastos fijos</span>
            <span>-{formatUSD(fixedExpUsd)}</span>
          </div>
          <div className="flex justify-between py-2 border-b border-[var(--border)] text-[var(--muted-foreground)]">
            <span>(−) Gastos variables</span>
            <span>-{formatUSD(variableExpUsd)}</span>
          </div>
          <div className="flex justify-between py-2 border-b border-[var(--border)] text-[var(--muted-foreground)]">
            <span>(−) Otros gastos operativos</span>
            <span>-{formatUSD(operatingExpUsd)}</span>
          </div>
          <div className="flex justify-between py-3 px-3 rounded-xl bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-950 font-bold text-base">
            <span>(=) Resultado Operativo Estimado</span>
            <span>{formatUSD(operatingIncomeUsd)}</span>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
