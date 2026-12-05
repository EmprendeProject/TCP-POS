"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  BarChart,
  Bar,
  CartesianGrid,
} from "recharts";
import {
  TrendingUp,
  TrendingDown,
  ShoppingCart,
  Receipt,
  Wallet,
  AlertTriangle,
  PackageCheck,
  Boxes,
  ArrowUpRight,
  Landmark,
  Flame,
  Award,
} from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { SelectNative } from "@/components/ui/input";
import { formatQty, formatUSD, formatVES, usdToVes } from "@/lib/currency";

export interface DashboardMetrics {
  range: string;
  branchScope: string;
  channelFilter: string;
  exchangeRate: number;
  todaySalesUsd: number;
  weekSalesUsd: number;
  monthSalesUsd: number;
  periodSalesUsd: number;
  prevPeriodSalesUsd: number;
  periodGrossProfitUsd: number;
  periodExpensesUsd: number;
  periodOperatingResultUsd: number;
  periodOrdersCount: number;
  avgTicketUsd: number;
  availableCashUsd: number;
  totalLiquidityUsd: number;
  dailySeries: { label: string; sales: number; profit: number }[];
  byPaymentMethod: { name: string; totalUsd: number }[];
  byChannel: { name: string; totalUsd: number }[];
  byBranch: { name: string; totalUsd: number }[];
  topSelling: { name: string; qty: number; revenueUsd: number }[];
  topProfitable: { name: string; profitUsd: number; marginPct: number }[];
  lowStockItems: { name: string; balance: number; minStock: number; unit: string }[];
  alerts: { id: string; severity: string; title: string; message: string }[];
  branches: { id: string; name: string }[];
  channels: { id: string; name: string }[];
}

export function DashboardView({ data }: { data: DashboardMetrics }) {
  const router = useRouter();
  const searchParams = useSearchParams();

  function updateFilter(key: string, value: string) {
    const params = new URLSearchParams(searchParams.toString());
    params.set(key, value);
    router.push(`/?${params.toString()}`);
  }

  const growthPct =
    data.prevPeriodSalesUsd > 0
      ? ((data.periodSalesUsd - data.prevPeriodSalesUsd) / data.prevPeriodSalesUsd) * 100
      : data.periodSalesUsd > 0
      ? 100
      : 0;

  return (
    <div className="space-y-6">
      {/* Header & Filters */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Centro de Control</h1>
          <p className="text-sm text-[var(--muted-foreground)]">
            Indicadores financieros y operativos en tiempo real calculados directamente desde tus transacciones.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <SelectNative
            className="w-36 h-9 text-xs rounded-full shadow-soft"
            value={data.range}
            onChange={(e) => updateFilter("range", e.target.value)}
          >
            <option value="today">Hoy</option>
            <option value="7d">Últimos 7 días</option>
            <option value="30d">Últimos 30 días</option>
            <option value="month">Mes actual</option>
          </SelectNative>

          <SelectNative
            className="w-40 h-9 text-xs rounded-full shadow-soft"
            value={data.branchScope}
            onChange={(e) => updateFilter("branch", e.target.value)}
          >
            <option value="current">Sucursal activa</option>
            <option value="all">Todas las sucursales</option>
            {data.branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </SelectNative>

          <SelectNative
            className="w-40 h-9 text-xs rounded-full shadow-soft"
            value={data.channelFilter}
            onChange={(e) => updateFilter("channel", e.target.value)}
          >
            <option value="all">Todos los canales</option>
            {data.channels.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </SelectNative>

          <Button size="sm" asChild>
            <Link href="/pos">
              <ShoppingCart className="h-3.5 w-3.5" />
              Ir al POS
            </Link>
          </Button>
        </div>
      </div>

      {/* Quick Actions Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <Link
          href="/pos"
          className="flex items-center justify-between rounded-2xl border border-[var(--border)] bg-[var(--card)] px-4 py-3.5 shadow-soft hover:border-[var(--brand)] transition-colors"
        >
          <span className="flex items-center gap-2.5 text-xs font-bold">
            <span className="h-8 w-8 rounded-full bg-[var(--brand-tint)] text-[var(--brand-ink)] flex items-center justify-center shrink-0">
              <ShoppingCart className="h-4 w-4" />
            </span>
            Nueva venta
          </span>
          <ArrowUpRight className="h-3.5 w-3.5 text-[var(--muted-foreground)]" />
        </Link>
        <Link
          href="/kitchen"
          className="flex items-center justify-between rounded-2xl border border-[var(--border)] bg-[var(--card)] px-4 py-3.5 shadow-soft hover:border-[var(--brand)] transition-colors"
        >
          <span className="flex items-center gap-2.5 text-xs font-bold">
            <span className="h-8 w-8 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300 flex items-center justify-center shrink-0">
              <PackageCheck className="h-4 w-4" />
            </span>
            Despacho
          </span>
          <ArrowUpRight className="h-3.5 w-3.5 text-[var(--muted-foreground)]" />
        </Link>
        <Link
          href="/finance/accounts"
          className="flex items-center justify-between rounded-2xl border border-[var(--border)] bg-[var(--card)] px-4 py-3.5 shadow-soft hover:border-[var(--brand)] transition-colors"
        >
          <span className="flex items-center gap-2.5 text-xs font-bold">
            <span className="h-8 w-8 rounded-full bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 flex items-center justify-center shrink-0">
              <Landmark className="h-4 w-4" />
            </span>
            Caja y bancos
          </span>
          <ArrowUpRight className="h-3.5 w-3.5 text-[var(--muted-foreground)]" />
        </Link>
        <Link
          href="/inventory"
          className="flex items-center justify-between rounded-2xl border border-[var(--border)] bg-[var(--card)] px-4 py-3.5 shadow-soft hover:border-[var(--brand)] transition-colors"
        >
          <span className="flex items-center gap-2.5 text-xs font-bold">
            <span className="h-8 w-8 rounded-full bg-sky-500/12 text-sky-700 dark:text-sky-300 flex items-center justify-center shrink-0">
              <Boxes className="h-4 w-4" />
            </span>
            Inventario
          </span>
          <ArrowUpRight className="h-3.5 w-3.5 text-[var(--muted-foreground)]" />
        </Link>
      </div>

      {/* Primary KPI Grid */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Card>
          <CardContent className="p-5 space-y-1.5">
            <div className="flex items-center justify-between">
              <p className="text-xs font-medium text-[var(--muted-foreground)]">
                Ventas del período
              </p>
              <Badge variant={growthPct >= 0 ? "success" : "destructive"} className="tabular-nums">
                {growthPct >= 0 ? (
                  <TrendingUp className="h-3 w-3" />
                ) : (
                  <TrendingDown className="h-3 w-3" />
                )}
                {growthPct >= 0 ? "+" : ""}
                {growthPct.toFixed(0)}%
              </Badge>
            </div>
            <p className="text-2xl font-bold tabular-nums">{formatUSD(data.periodSalesUsd)}</p>
            <p className="text-xs text-[var(--muted-foreground)] tabular-nums">
              {formatVES(usdToVes(data.periodSalesUsd, data.exchangeRate))}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-5 space-y-1.5">
            <p className="text-xs font-medium text-[var(--muted-foreground)]">
              Ganancia bruta
            </p>
            <p className="text-2xl font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
              {formatUSD(data.periodGrossProfitUsd)}
            </p>
            <p className="text-xs text-[var(--muted-foreground)] tabular-nums">
              Resultado op.:{" "}
              <strong
                className={
                  data.periodOperatingResultUsd >= 0 ? "text-emerald-600" : "text-red-600"
                }
              >
                {formatUSD(data.periodOperatingResultUsd)}
              </strong>
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-5 space-y-1.5">
            <p className="text-xs font-medium text-[var(--muted-foreground)] flex items-center gap-1.5">
              <Receipt className="h-3.5 w-3.5 text-[var(--brand)]" />
              Pedidos & Ticket promedio
            </p>
            <p className="text-2xl font-bold tabular-nums">{data.periodOrdersCount}</p>
            <p className="text-xs text-[var(--muted-foreground)] tabular-nums">
              Ticket promedio: <strong className="text-[var(--foreground)]">{formatUSD(data.avgTicketUsd)}</strong>
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-5 space-y-1.5">
            <p className="text-xs font-medium text-[var(--muted-foreground)] flex items-center gap-1.5">
              <Wallet className="h-3.5 w-3.5 text-blue-600" />
              Dinero en caja / Total
            </p>
            <p className="text-2xl font-bold tabular-nums">{formatUSD(data.availableCashUsd)}</p>
            <p className="text-xs text-[var(--muted-foreground)] tabular-nums">
              Total cuentas: <strong className="text-[var(--foreground)]">{formatUSD(data.totalLiquidityUsd)}</strong>
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Period Pulse Strip (Día / Semana / Mes / Gastos) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-xl border border-[var(--border)] bg-[var(--card)] px-4 py-3">
          <p className="text-[11px] text-[var(--muted-foreground)]">Ventas de hoy</p>
          <p className="text-base font-bold tabular-nums mt-0.5">{formatUSD(data.todaySalesUsd)}</p>
        </div>
        <div className="rounded-xl border border-[var(--border)] bg-[var(--card)] px-4 py-3">
          <p className="text-[11px] text-[var(--muted-foreground)]">Ventas últimos 7 días</p>
          <p className="text-base font-bold tabular-nums mt-0.5">{formatUSD(data.weekSalesUsd)}</p>
        </div>
        <div className="rounded-xl border border-[var(--border)] bg-[var(--card)] px-4 py-3">
          <p className="text-[11px] text-[var(--muted-foreground)]">Ventas mes actual</p>
          <p className="text-base font-bold tabular-nums mt-0.5">{formatUSD(data.monthSalesUsd)}</p>
        </div>
        <div className="rounded-xl border border-[var(--border)] bg-[var(--card)] px-4 py-3">
          <p className="text-[11px] text-[var(--muted-foreground)]">Gastos operativos (período)</p>
          <p className="text-base font-bold tabular-nums text-red-600 dark:text-red-400 mt-0.5">
            {formatUSD(data.periodExpensesUsd)}
          </p>
        </div>
      </div>

      {/* Charts Row */}
      <div className="grid lg:grid-cols-12 gap-5">
        <Card className="lg:col-span-8">
          <CardHeader>
            <CardTitle>Evolución de Ventas y Ganancia Bruta ($ USD)</CardTitle>
            <CardDescription>Tendencia diaria basada en ventas completadas.</CardDescription>
          </CardHeader>
          <CardContent className="h-[260px]">
            {data.dailySeries.length === 0 ? (
              <div className="h-full flex items-center justify-center text-xs text-[var(--muted-foreground)]">
                Aún no hay ventas en este período. Registra tu primera venta en el POS.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={data.dailySeries} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" opacity={0.18} />
                  <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} tickFormatter={(v) => `$${v}`} />
                  <Tooltip
                    formatter={(val: number, name: string) => [
                      formatUSD(val),
                      name === "sales" ? "Ventas" : "Ganancia bruta",
                    ]}
                  />
                  <Area
                    type="monotone"
                    dataKey="sales"
                    stroke="var(--brand)"
                    fill="var(--brand)"
                    fillOpacity={0.15}
                    strokeWidth={2}
                  />
                  <Area
                    type="monotone"
                    dataKey="profit"
                    stroke="#059669"
                    fill="#059669"
                    fillOpacity={0.12}
                    strokeWidth={2}
                  />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>

        <Card className="lg:col-span-4">
          <CardHeader>
            <CardTitle>Ventas por Método de Pago</CardTitle>
            <CardDescription>Equivalente en USD según tasa histórica.</CardDescription>
          </CardHeader>
          <CardContent className="h-[260px]">
            {data.byPaymentMethod.length === 0 ? (
              <div className="h-full flex items-center justify-center text-xs text-[var(--muted-foreground)]">
                Sin pagos registrados en este período.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={data.byPaymentMethod}
                  layout="vertical"
                  margin={{ top: 4, right: 16, left: 4, bottom: 0 }}
                >
                  <XAxis type="number" tick={{ fontSize: 11 }} tickFormatter={(v) => `$${v}`} />
                  <YAxis type="category" dataKey="name" tick={{ fontSize: 11 }} width={95} />
                  <Tooltip formatter={(val: number) => [formatUSD(val), "Cobrado"]} />
                  <Bar dataKey="totalUsd" fill="var(--brand)" radius={[0, 6, 6, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Bottom Operational & Alerts Grid */}
      <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-5">
        {/* Top Selling & Profitable */}
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-sm">
              <Flame className="h-4 w-4 text-[var(--brand)]" />
              Productos más vendidos
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2.5">
            {data.topSelling.length === 0 ? (
              <p className="text-xs text-[var(--muted-foreground)]">Sin ventas en el período.</p>
            ) : (
              data.topSelling.map((p, idx) => (
                <div
                  key={p.name}
                  className="flex items-center justify-between text-xs border-b border-[var(--border)]/60 pb-2 last:border-0"
                >
                  <span className="font-medium truncate pr-2">
                    <span className="text-[var(--muted-foreground)] mr-1.5">#{idx + 1}</span>
                    {p.name}
                  </span>
                  <span className="tabular-nums shrink-0 text-right">
                    <strong>{formatUSD(p.revenueUsd)}</strong>{" "}
                    <span className="text-[var(--muted-foreground)]">({p.qty} un)</span>
                  </span>
                </div>
              ))
            )}
          </CardContent>
        </Card>

        {/* Top Profitable & Channels */}
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-sm">
              <Award className="h-4 w-4 text-emerald-600" />
              Más rentables y canales
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              {data.topProfitable.length === 0 ? (
                <p className="text-xs text-[var(--muted-foreground)]">
                  Sin datos de rentabilidad aún.
                </p>
              ) : (
                data.topProfitable.slice(0, 4).map((p) => (
                  <div key={p.name} className="flex items-center justify-between text-xs">
                    <span className="font-medium truncate pr-2">{p.name}</span>
                    <span className="tabular-nums font-semibold text-emerald-600 dark:text-emerald-400">
                      {formatUSD(p.profitUsd)} ({p.marginPct}%)
                    </span>
                  </div>
                ))
              )}
            </div>

            {data.byChannel.length > 0 && (
              <div className="pt-3 border-t border-[var(--border)] space-y-1.5">
                <p className="text-[11px] font-semibold text-[var(--muted-foreground)] uppercase">
                  Ventas por canal
                </p>
                {data.byChannel.map((ch) => (
                  <div key={ch.name} className="flex justify-between text-xs tabular-nums">
                    <span>{ch.name}</span>
                    <strong>{formatUSD(ch.totalUsd)}</strong>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Low Stock & Alerts */}
        <Card>
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between">
              <CardTitle className="flex items-center gap-2 text-sm">
                <AlertTriangle className="h-4 w-4 text-amber-500" />
                Alertas e Inventario Bajo
              </CardTitle>
              <Link
                href="/inventory"
                className="text-xs font-medium text-[var(--brand)] hover:underline"
              >
                Ver stock
              </Link>
            </div>
          </CardHeader>
          <CardContent className="space-y-2.5">
            {data.lowStockItems.length === 0 && data.alerts.length === 0 ? (
              <p className="text-xs text-emerald-600 dark:text-emerald-400 font-medium">
                Sin alertas críticas. Inventario y caja en niveles saludables.
              </p>
            ) : (
              <>
                {data.lowStockItems.slice(0, 5).map((item) => (
                  <div
                    key={item.name}
                    className="flex items-center justify-between rounded-lg bg-amber-500/10 px-3 py-2 text-xs"
                  >
                    <span className="font-medium truncate pr-2">{item.name}</span>
                    <span className="tabular-nums font-bold text-amber-700 dark:text-amber-300 shrink-0">
                      {formatQty(item.balance, item.unit)} / mín {formatQty(item.minStock)}
                    </span>
                  </div>
                ))}
                {data.alerts.slice(0, 3).map((al) => (
                  <div
                    key={al.id}
                    className="rounded-lg border border-[var(--border)] px-3 py-2 text-xs"
                  >
                    <p className="font-semibold">{al.title}</p>
                    <p className="text-[11px] text-[var(--muted-foreground)] mt-0.5">
                      {al.message}
                    </p>
                  </div>
                ))}
              </>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
