"use client";

import { useState } from "react";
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
  Banknote,
  AlertTriangle,
  PackageCheck,
  Landmark,
  Flame,
  Award,
  Package,
  BarChart3,
  UserCog,
  Users,
  Truck,
  ClipboardList,
  Building2,
  Sparkles,
  ChevronDown,
  ChevronUp,
} from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { SelectNative } from "@/components/ui/input";
import { formatQty, formatUSD, formatVES, usdToVes } from "@/lib/currency";

export interface DashboardMetrics {
  range: string;
  branchScope: string;
  channelFilter: string;
  exchangeRate: number;
  todaySalesUsd: number;
  yesterdaySalesUsd: number;
  todayExpensesUsd: number;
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
  const [showStats, setShowStats] = useState(false);

  function updateFilter(key: string, value: string) {
    const params = new URLSearchParams(searchParams.toString());
    params.set(key, value);
    router.push(`/?${params.toString()}`);
  }

  const todayVsYesterdayPct =
    data.yesterdaySalesUsd > 0
      ? ((data.todaySalesUsd - data.yesterdaySalesUsd) / data.yesterdaySalesUsd) * 100
      : data.todaySalesUsd > 0
      ? 100
      : 0;

  const todayBalanceUsd = data.todaySalesUsd - data.todayExpensesUsd;

  const SHORTCUT_TILES = [
    {
      label: "Trabajadores",
      href: "/employees",
      icon: UserCog,
      tint: "bg-sky-500/12 text-sky-600 dark:text-sky-400",
    },
    {
      label: "Caja y Bancos",
      href: "/finance/accounts",
      icon: Landmark,
      tint: "bg-emerald-500/12 text-emerald-600 dark:text-emerald-400",
    },
    {
      label: "Pedidos",
      href: "/orders",
      icon: ClipboardList,
      tint: "bg-violet-500/12 text-violet-600 dark:text-violet-400",
    },
    {
      label: "Clientes",
      href: "/customers",
      icon: Users,
      tint: "bg-amber-500/15 text-amber-700 dark:text-amber-400",
    },
    {
      label: "Proveedores",
      href: "/suppliers",
      icon: Truck,
      tint: "bg-orange-500/15 text-orange-600 dark:text-orange-400",
    },
    {
      label: "Despacho",
      href: "/kitchen",
      icon: PackageCheck,
      tint: "bg-teal-500/12 text-teal-600 dark:text-teal-400",
    },
    {
      label: "Sucursales",
      href: "/branches",
      icon: Building2,
      tint: "bg-indigo-500/12 text-indigo-600 dark:text-indigo-400",
    },
    {
      label: "TCP AI",
      href: "/ai",
      icon: Sparkles,
      tint: "bg-[var(--brand-tint)] text-[var(--brand-ink)]",
    },
  ];

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      {/* HERO CARD: "Tu negocio hoy" (Exact Treinta-inspired clarity in our Warm Cream/Caramel palette) */}
      <Card className="rounded-3xl overflow-hidden border-[var(--border)] bg-[var(--card)] shadow-float">
        <CardContent className="p-5 sm:p-6 space-y-5">
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-1">
              <p className="text-sm font-bold text-[var(--foreground)]">
                Tu negocio hoy
              </p>
              <p className="text-3xl sm:text-4xl font-extrabold tracking-tight tabular-nums">
                {formatUSD(data.todaySalesUsd)}
              </p>
              <p className="text-xs text-[var(--muted-foreground)] tabular-nums">
                Ventas hoy · {formatVES(usdToVes(data.todaySalesUsd, data.exchangeRate))}
              </p>
            </div>

            <div className="flex flex-col items-end gap-1">
              <span className="text-[11px] text-[var(--muted-foreground)]">vs ayer</span>
              <span
                className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-bold tabular-nums ${
                  todayVsYesterdayPct >= 0
                    ? "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300"
                    : "bg-red-500/12 text-red-700 dark:text-red-300"
                }`}
              >
                {todayVsYesterdayPct >= 0 ? (
                  <TrendingUp className="h-3.5 w-3.5" />
                ) : (
                  <TrendingDown className="h-3.5 w-3.5" />
                )}
                {Math.abs(todayVsYesterdayPct).toFixed(1)}%
              </span>
            </div>
          </div>

          <div className="border-t border-[var(--border)] pt-4 grid grid-cols-2 gap-4 tabular-nums">
            <div>
              <p
                className={`text-xl sm:text-2xl font-extrabold ${
                  todayBalanceUsd >= 0
                    ? "text-emerald-600 dark:text-emerald-400"
                    : "text-red-600 dark:text-red-400"
                }`}
              >
                {formatUSD(todayBalanceUsd)}
              </p>
              <p className="text-xs font-medium text-[var(--muted-foreground)] mt-0.5">
                Balance hoy
              </p>
            </div>
            <div className="text-right">
              <p className="text-xl sm:text-2xl font-extrabold text-red-600 dark:text-red-400">
                {formatUSD(data.todayExpensesUsd)}
              </p>
              <p className="text-xs font-medium text-[var(--muted-foreground)] mt-0.5">
                Gastos hoy
              </p>
            </div>
          </div>

          {/* Primary High-Contrast Pill CTA: Registrar venta */}
          <Button
            size="lg"
            asChild
            className="w-full h-12 rounded-full bg-stone-900 text-white hover:bg-stone-800 dark:bg-[var(--brand)] dark:hover:brightness-110 shadow-md text-sm font-bold"
          >
            <Link href="/pos">
              <Banknote className="h-4 w-4" />
              Registrar venta
            </Link>
          </Button>
        </CardContent>
      </Card>

      {/* SECTION 2: "Descubre todo lo que puedes hacer" (Clean App-Launcher Grid) */}
      <div className="space-y-3.5">
        <h2 className="text-base sm:text-lg font-bold tracking-tight px-0.5">
          Accesos rápidos de tu negocio
        </h2>

        {/* Featured 2-Column Wide Cards (Catálogo + Estadísticas) */}
        <div className="grid grid-cols-2 gap-3">
          <Link
            href="/products"
            className="flex items-center gap-3 rounded-2xl border border-[var(--border)] bg-[var(--card)] p-4 shadow-soft hover:border-[var(--brand)] transition-all active:scale-[0.99]"
          >
            <span className="h-11 w-11 rounded-2xl bg-[var(--brand-tint)] text-[var(--brand-ink)] flex items-center justify-center shrink-0">
              <Package className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <p className="font-bold text-sm leading-tight">Productos y Combos</p>
              <p className="text-[11px] text-[var(--muted-foreground)] hidden sm:block mt-0.5">
                Catálogo y precios
              </p>
            </div>
          </Link>

          <button
            type="button"
            onClick={() => setShowStats((v) => !v)}
            className="flex items-center justify-between gap-2 text-left rounded-2xl border border-[var(--border)] bg-[var(--card)] p-4 shadow-soft hover:border-[var(--brand)] transition-all active:scale-[0.99] cursor-pointer"
          >
            <span className="flex items-center gap-3 min-w-0">
              <span className="h-11 w-11 rounded-2xl bg-emerald-500/12 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                <BarChart3 className="h-5 w-5" />
              </span>
              <span className="min-w-0">
                <span className="block font-bold text-sm leading-tight">
                  Estadísticas
                </span>
                <span className="hidden sm:block text-[11px] text-[var(--muted-foreground)] mt-0.5">
                  Gráficos y márgenes
                </span>
              </span>
            </span>
            {showStats ? (
              <ChevronUp className="h-4 w-4 text-[var(--muted-foreground)] shrink-0" />
            ) : (
              <ChevronDown className="h-4 w-4 text-[var(--muted-foreground)] shrink-0" />
            )}
          </button>
        </div>

        {/* 3-col Mobile / 4-col iPad & Desktop Module Tiles */}
        <div className="grid grid-cols-3 sm:grid-cols-4 gap-3">
          {SHORTCUT_TILES.map((tile) => {
            const Icon = tile.icon;
            return (
              <Link
                key={tile.href}
                href={tile.href}
                className="flex flex-col items-center justify-center gap-2.5 rounded-2xl border border-[var(--border)] bg-[var(--card)] px-2 py-4 text-center shadow-soft hover:border-[var(--brand)] transition-all active:scale-[0.97]"
              >
                <span
                  className={`h-11 w-11 rounded-2xl flex items-center justify-center ${tile.tint}`}
                >
                  <Icon className="h-5 w-5" />
                </span>
                <span className="text-xs font-semibold leading-tight">
                  {tile.label}
                </span>
              </Link>
            );
          })}
        </div>
      </div>

      {/* Low Stock Alert Banner (only if real alerts exist) */}
      {(data.lowStockItems.length > 0 || data.alerts.length > 0) && (
        <Card className="border-amber-500/35 bg-amber-500/[0.06]">
          <CardContent className="p-4 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <span className="h-10 w-10 rounded-full bg-amber-500/20 text-amber-700 dark:text-amber-300 flex items-center justify-center shrink-0">
                <AlertTriangle className="h-5 w-5" />
              </span>
              <div className="min-w-0">
                <p className="font-bold text-xs sm:text-sm">
                  {data.lowStockItems.length > 0
                    ? `${data.lowStockItems.length} producto(s) con unidades bajas`
                    : data.alerts[0]?.title}
                </p>
                <p className="text-xs text-[var(--muted-foreground)] truncate">
                  {data.lowStockItems.length > 0
                    ? data.lowStockItems
                        .slice(0, 3)
                        .map((i) => `${i.name} (${formatQty(i.balance, i.unit)})`)
                        .join(" · ")
                    : data.alerts[0]?.message}
                </p>
              </div>
            </div>
            <Button size="sm" variant="soft" asChild className="shrink-0">
              <Link href="/inventory">Revisar</Link>
            </Button>
          </CardContent>
        </Card>
      )}

      {/* LIVE BI & ANALYTICS SECTION (Always visible on desktop lg+, toggleable via Estadísticas on phone/iPad) */}
      <div className={`${showStats ? "block" : "hidden lg:block"} space-y-5 pt-2`}>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold tracking-tight">Estadísticas en vivo</h2>
            <p className="text-xs text-[var(--muted-foreground)]">
              Semana: <strong>{formatUSD(data.weekSalesUsd)}</strong> · Mes:{" "}
              <strong>{formatUSD(data.monthSalesUsd)}</strong> · Liquidez:{" "}
              <strong className="text-[var(--brand)]">
                {formatUSD(data.totalLiquidityUsd)}
              </strong>
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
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
              className="w-36 h-9 text-xs rounded-full shadow-soft"
              value={data.branchScope}
              onChange={(e) => updateFilter("branch", e.target.value)}
            >
              <option value="current">Sucursal activa</option>
              <option value="all">Todas</option>
              {data.branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </SelectNative>
            <SelectNative
              className="w-36 h-9 text-xs rounded-full shadow-soft"
              value={data.channelFilter}
              onChange={(e) => updateFilter("channel", e.target.value)}
            >
              <option value="all">Todos canales</option>
              {data.channels.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </SelectNative>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 tabular-nums">
          <Card>
            <CardContent className="p-4">
              <p className="text-[11px] text-[var(--muted-foreground)]">Ventas período</p>
              <p className="text-lg font-bold mt-0.5">{formatUSD(data.periodSalesUsd)}</p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-4">
              <p className="text-[11px] text-[var(--muted-foreground)]">Ganancia bruta</p>
              <p className="text-lg font-bold text-emerald-600 dark:text-emerald-400 mt-0.5">
                {formatUSD(data.periodGrossProfitUsd)}
              </p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-4">
              <p className="text-[11px] text-[var(--muted-foreground)]">Pedidos / Ticket</p>
              <p className="text-lg font-bold mt-0.5">
                {data.periodOrdersCount}{" "}
                <span className="text-xs font-normal text-[var(--muted-foreground)]">
                  · {formatUSD(data.avgTicketUsd)}
                </span>
              </p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-4">
              <p className="text-[11px] text-[var(--muted-foreground)]">Efectivo en caja</p>
              <p className="text-lg font-bold mt-0.5">{formatUSD(data.availableCashUsd)}</p>
            </CardContent>
          </Card>
        </div>

        <div className="grid lg:grid-cols-12 gap-4">
          <Card className="lg:col-span-8">
            <CardHeader>
              <CardTitle>Evolución de Ventas y Ganancia ($ USD)</CardTitle>
              <CardDescription>Tendencia diaria real del período seleccionado.</CardDescription>
            </CardHeader>
            <CardContent className="h-[240px]">
              {data.dailySeries.length === 0 ? (
                <div className="h-full flex items-center justify-center text-xs text-[var(--muted-foreground)]">
                  Aún no hay ventas en este período.
                </div>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart
                    data={data.dailySeries}
                    margin={{ top: 8, right: 12, left: -12, bottom: 0 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" opacity={0.18} />
                    <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 11 }} tickFormatter={(v) => `$${v}`} />
                    <Tooltip
                      formatter={(val: number, name: string) => [
                        formatUSD(val),
                        name === "sales" ? "Ventas" : "Ganancia",
                      ]}
                    />
                    <Area
                      type="monotone"
                      dataKey="sales"
                      stroke="var(--brand)"
                      fill="var(--brand)"
                      fillOpacity={0.16}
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
              <CardTitle>Por Método de Pago</CardTitle>
              <CardDescription>Equivalente USD con tasa histórica.</CardDescription>
            </CardHeader>
            <CardContent className="h-[240px]">
              {data.byPaymentMethod.length === 0 ? (
                <div className="h-full flex items-center justify-center text-xs text-[var(--muted-foreground)]">
                  Sin pagos en el período.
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
                    <Bar dataKey="totalUsd" fill="var(--brand)" radius={[0, 8, 8, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              )}
            </CardContent>
          </Card>
        </div>

        <div className="grid sm:grid-cols-2 gap-4">
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center gap-2 text-sm">
                <Flame className="h-4 w-4 text-[var(--brand)]" />
                Productos más vendidos
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2.5">
              {data.topSelling.length === 0 ? (
                <p className="text-xs text-[var(--muted-foreground)]">Sin ventas aún.</p>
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
                    <span className="tabular-nums shrink-0">
                      <strong>{formatUSD(p.revenueUsd)}</strong>{" "}
                      <span className="text-[var(--muted-foreground)]">({p.qty} un)</span>
                    </span>
                  </div>
                ))
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center gap-2 text-sm">
                <Award className="h-4 w-4 text-emerald-600" />
                Más rentables
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2.5">
              {data.topProfitable.length === 0 ? (
                <p className="text-xs text-[var(--muted-foreground)]">Sin datos aún.</p>
              ) : (
                data.topProfitable.map((p) => (
                  <div
                    key={p.name}
                    className="flex items-center justify-between text-xs border-b border-[var(--border)]/60 pb-2 last:border-0"
                  >
                    <span className="font-medium truncate pr-2">{p.name}</span>
                    <span className="tabular-nums font-semibold text-emerald-600 dark:text-emerald-400">
                      {formatUSD(p.profitUsd)} ({p.marginPct}%)
                    </span>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
