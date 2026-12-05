"use client";

import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useTheme } from "next-themes";
import {
  PanelLeftClose,
  PanelLeftOpen,
  Sun,
  Moon,
  Bell,
  LogOut,
  Menu,
  X,
  Building2,
  CircleDot,
  DollarSign,
  FlaskConical,
  ChevronRight,
  LayoutGrid,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { formatRate } from "@/lib/currency";
import { NAVIGATION_GROUPS, MOBILE_NAV_ITEMS } from "./navigation-config";
import { RateModal } from "./rate-modal";
import { signOutAction, switchBranchAction } from "@/modules/auth/actions";
import type { AppContext } from "@/types/domain";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

export function AppShell({
  context,
  children,
}: {
  context: AppContext;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const { theme, setTheme } = useTheme();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [rateModalOpen, setRateModalOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [switchingBranch, startBranchTransition] = useTransition();

  useEffect(() => {
    setMounted(true);
    const saved = localStorage.getItem("tcp_sidebar_collapsed");
    if (saved === "1") setCollapsed(true);
  }, []);

  // Apply business primary brand color dynamically (mapping old default to warm caramel)
  useEffect(() => {
    const rawColor = context.business.branding_json?.primaryColor;
    const primary =
      !rawColor || rawColor.toUpperCase() === "#EA580C" ? "#E07A16" : rawColor;
    document.documentElement.style.setProperty("--brand", primary);
    document.documentElement.style.setProperty("--ring", primary);
  }, [context.business.branding_json?.primaryColor]);

  function toggleSidebar() {
    setCollapsed((prev) => {
      const next = !prev;
      localStorage.setItem("tcp_sidebar_collapsed", next ? "1" : "0");
      return next;
    });
  }

  function handleBranchChange(branchId: string) {
    startBranchTransition(async () => {
      await switchBranchAction(branchId);
      router.refresh();
    });
  }

  function isActive(href: string) {
    if (href === "/") return pathname === "/";
    return pathname === href || pathname.startsWith(`${href}/`);
  }

  const isOnPrimaryMobileTab = MOBILE_NAV_ITEMS.some((i) => isActive(i.href));

  return (
    <div className="min-h-screen flex bg-[var(--background)] text-[var(--foreground)]">
      {/* Desktop Collapsible Sidebar (xl+ keeps iPad in native touch dock experience) */}
      <aside
        className={cn(
          "hidden xl:flex flex-col fixed inset-y-0 left-0 z-30 border-r border-[var(--border)] bg-[var(--card)] transition-all duration-200",
          collapsed ? "w-[78px]" : "w-[262px]"
        )}
      >
        {/* Brand Header */}
        <div className="h-16 flex items-center justify-between px-4 border-b border-[var(--border)] bg-[var(--header-bg)]/60 shrink-0">
          <Link
            href="/"
            className="flex items-center gap-3 min-w-0 overflow-hidden"
          >
            <div className="h-10 w-10 shrink-0 rounded-full bg-[var(--brand)] text-white flex items-center justify-center font-bold text-xs shadow-sm">
              TCP
            </div>
            {!collapsed && (
              <div className="min-w-0">
                <p className="text-sm font-bold tracking-tight truncate">
                  {context.business.name}
                </p>
                <p className="text-[11px] text-[var(--muted-foreground)] truncate">
                  {context.roleName}
                </p>
              </div>
            )}
          </Link>
          {!collapsed && (
            <button
              type="button"
              onClick={toggleSidebar}
              className="rounded-full p-2 text-[var(--muted-foreground)] hover:bg-[var(--brand-soft)] cursor-pointer"
              title="Colapsar menú"
            >
              <PanelLeftClose className="h-4 w-4" />
            </button>
          )}
        </div>

        {/* Navigation Groups */}
        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
          {NAVIGATION_GROUPS.map((group) => (
            <div key={group.title}>
              {!collapsed ? (
                <p className="px-3 mb-1.5 text-[10px] font-bold tracking-wider text-[var(--muted-foreground)]/80 uppercase">
                  {group.title}
                </p>
              ) : (
                <div className="my-2 mx-3 border-t border-[var(--border)] first:hidden" />
              )}
              <ul className="space-y-1">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const active = isActive(item.href);
                  return (
                    <li key={item.href}>
                      <Link
                        href={item.href}
                        title={collapsed ? item.label : undefined}
                        className={cn(
                          "flex items-center gap-3 rounded-full px-3 py-2 text-[13px] font-semibold transition-all",
                          collapsed && "justify-center px-0 h-11 w-11 mx-auto",
                          active
                            ? "bg-[var(--brand)] text-white shadow-[0_4px_12px_color-mix(in_srgb,var(--brand)_26%,transparent)]"
                            : "text-[var(--muted-foreground)] hover:bg-[var(--brand-soft)] hover:text-[var(--foreground)]"
                        )}
                      >
                        <Icon className="h-4 w-4 shrink-0" />
                        {!collapsed && (
                          <span className="truncate">{item.label}</span>
                        )}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </nav>

        {/* Sidebar Footer */}
        <div className="p-3 border-t border-[var(--border)] shrink-0">
          {collapsed ? (
            <button
              type="button"
              onClick={toggleSidebar}
              className="w-11 h-11 mx-auto flex items-center justify-center rounded-full bg-[var(--brand-soft)] text-[var(--muted-foreground)] hover:text-[var(--brand)] cursor-pointer"
              title="Expandir menú"
            >
              <PanelLeftOpen className="h-4 w-4" />
            </button>
          ) : (
            <div className="flex items-center justify-between gap-2 rounded-2xl bg-[var(--brand-soft)]/70 px-3 py-2">
              <div className="min-w-0">
                <p className="text-xs font-semibold truncate">
                  {context.user.fullName}
                </p>
                <p className="text-[11px] text-[var(--muted-foreground)] truncate">
                  {context.user.email}
                </p>
              </div>
              <form action={signOutAction}>
                <button
                  type="submit"
                  className="rounded-full p-2 text-[var(--muted-foreground)] hover:bg-red-500/12 hover:text-red-600 cursor-pointer"
                  title="Cerrar sesión"
                >
                  <LogOut className="h-4 w-4" />
                </button>
              </form>
            </div>
          )}
        </div>
      </aside>

      {/* Main Content Area */}
      <div
        className={cn(
          "flex-1 flex flex-col min-w-0 transition-all duration-200",
          collapsed ? "xl:pl-[78px]" : "xl:pl-[262px]"
        )}
      >
        {/* Demo Mode Explicit Banner */}
        {context.business.is_demo && (
          <div className="bg-[var(--brand-tint)] border-b border-[var(--border)] px-4 py-1.5 flex items-center justify-between text-xs text-[var(--brand-ink)]">
            <div className="flex items-center gap-2 font-semibold">
              <FlaskConical className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">
                MODO DEMO activo — Datos de prueba separados de producción.
              </span>
            </div>
            <Link
              href="/settings"
              className="font-bold underline underline-offset-2 shrink-0 ml-2"
            >
              Limpiar
            </Link>
          </div>
        )}

        {/* Warm Native App Header */}
        <header className="sticky top-0 z-20 h-16 border-b border-[var(--border)] bg-[var(--header-bg)]/95 backdrop-blur-md px-3.5 sm:px-6 flex items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5 min-w-0">
            {/* Mobile & iPad Drawer Trigger */}
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="xl:hidden h-10 w-10 shrink-0 rounded-full border border-[var(--border)] bg-[var(--card)] flex items-center justify-center text-[var(--foreground)] shadow-soft active:scale-95 transition-transform cursor-pointer"
              aria-label="Abrir menú completo"
            >
              <Menu className="h-4 w-4" />
            </button>

            {/* Branch Pill */}
            <div className="flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--card)] px-3 py-1.5 text-xs shadow-soft">
              <Building2 className="h-3.5 w-3.5 text-[var(--brand)] shrink-0" />
              {context.branches.length > 1 ? (
                <select
                  aria-label="Seleccionar sucursal"
                  value={context.branch.id}
                  disabled={switchingBranch}
                  onChange={(e) => handleBranchChange(e.target.value)}
                  className="bg-transparent font-semibold focus:outline-none max-w-[125px] sm:max-w-[200px] truncate cursor-pointer"
                >
                  {context.branches.map((br) => (
                    <option key={br.id} value={br.id}>
                      {br.name}
                    </option>
                  ))}
                </select>
              ) : (
                <span className="font-semibold truncate max-w-[125px] sm:max-w-[200px]">
                  {context.branch.name}
                </span>
              )}
            </div>

            {/* Cash Status Pill */}
            <Link href="/finance/accounts" className="hidden md:inline-flex">
              <Badge
                variant={context.openCashSession ? "success" : "warning"}
                className="cursor-pointer py-1 px-3"
              >
                <CircleDot className="h-3 w-3" />
                {context.openCashSession ? "Caja abierta" : "Caja cerrada"}
              </Badge>
            </Link>
          </div>

          {/* Right Utilities */}
          <div className="flex items-center gap-2">
            {/* Interactive Exchange Rate Pill */}
            <button
              type="button"
              onClick={() => setRateModalOpen(true)}
              className="flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--card)] px-3 py-1.5 text-xs font-semibold hover:border-[var(--brand)] shadow-soft transition-colors cursor-pointer"
              title="Actualizar tasa de cambio BCV / Manual"
            >
              <span className="h-5 w-5 rounded-full bg-[var(--brand-tint)] text-[var(--brand-ink)] flex items-center justify-center shrink-0">
                <DollarSign className="h-3 w-3" />
              </span>
              <span className="hidden sm:inline text-[var(--muted-foreground)] font-medium">
                {context.exchangeRate.source === "custom_manual" ? "Tasa" : "BCV"}
              </span>
              <span className="tabular-nums font-bold">
                Bs. {formatRate(context.exchangeRate.rate)}
              </span>
            </button>

            {/* Notifications Circle */}
            <Link
              href="/automations"
              className="relative h-10 w-10 rounded-full border border-[var(--border)] bg-[var(--card)] flex items-center justify-center text-[var(--muted-foreground)] hover:text-[var(--brand)] shadow-soft"
              title="Alertas y notificaciones"
            >
              <Bell className="h-4 w-4" />
              {context.unreadNotifications > 0 && (
                <span className="absolute -top-0.5 -right-0.5 h-4 min-w-4 px-1 rounded-full bg-[var(--brand)] text-[10px] font-bold text-white flex items-center justify-center tabular-nums">
                  {context.unreadNotifications > 9 ? "9+" : context.unreadNotifications}
                </span>
              )}
            </Link>

            {/* Theme Circle */}
            {mounted && (
              <button
                type="button"
                onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
                className="h-10 w-10 rounded-full border border-[var(--border)] bg-[var(--card)] flex items-center justify-center text-[var(--muted-foreground)] hover:text-[var(--brand)] shadow-soft cursor-pointer"
                title="Cambiar tema claro/oscuro"
              >
                {theme === "dark" ? (
                  <Sun className="h-4 w-4" />
                ) : (
                  <Moon className="h-4 w-4" />
                )}
              </button>
            )}
          </div>
        </header>

        {/* Main Workspace Container (extra bottom padding for floating pill dock on mobile/iPad) */}
        <main className="flex-1 px-3.5 py-4 sm:px-6 sm:py-6 pb-28 xl:pb-10 max-w-[1560px] w-full mx-auto">
          {children}
        </main>
      </div>

      {/* Signature Floating Expandable Pill Bottom Nav (Phone & iPad) */}
      <div className="xl:hidden fixed bottom-3 inset-x-3 z-30 pointer-events-none flex justify-center pb-[env(safe-area-inset-bottom)]">
        <nav
          aria-label="Navegación principal"
          className="pointer-events-auto w-full max-w-md rounded-full border border-[var(--border)] bg-[var(--card)]/95 backdrop-blur-xl px-2 py-2 shadow-float flex items-center justify-between gap-1"
        >
          {MOBILE_NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = isActive(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  "flex items-center justify-center rounded-full transition-all duration-200 min-h-[44px]",
                  active
                    ? "bg-[var(--brand)] text-white pl-1.5 pr-4 gap-2 shadow-[0_4px_14px_color-mix(in_srgb,var(--brand)_35%,transparent)]"
                    : "h-11 w-11 bg-[var(--brand-soft)] text-[var(--foreground)]/75 hover:text-[var(--brand)]"
                )}
              >
                <span
                  className={cn(
                    "flex items-center justify-center rounded-full",
                    active ? "h-8 w-8 bg-white/20" : ""
                  )}
                >
                  <Icon className="h-[18px] w-[18px]" />
                </span>
                {active && (
                  <span className="text-xs font-bold tracking-tight whitespace-nowrap">
                    {item.label}
                  </span>
                )}
              </Link>
            );
          })}

          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            className={cn(
              "flex items-center justify-center rounded-full transition-all duration-200 min-h-[44px] cursor-pointer",
              !isOnPrimaryMobileTab
                ? "bg-[var(--brand)] text-white pl-1.5 pr-4 gap-2 shadow-[0_4px_14px_color-mix(in_srgb,var(--brand)_35%,transparent)]"
                : "h-11 w-11 bg-[var(--brand-soft)] text-[var(--foreground)]/75 hover:text-[var(--brand)]"
            )}
          >
            <span
              className={cn(
                "flex items-center justify-center rounded-full",
                !isOnPrimaryMobileTab ? "h-8 w-8 bg-white/20" : ""
              )}
            >
              <LayoutGrid className="h-[18px] w-[18px]" />
            </span>
            {!isOnPrimaryMobileTab && (
              <span className="text-xs font-bold tracking-tight whitespace-nowrap">
                Menú
              </span>
            )}
          </button>
        </nav>
      </div>

      {/* Full Modules Drawer (Phone & iPad) */}
      {mobileMenuOpen && (
        <div className="xl:hidden fixed inset-0 z-50 flex">
          <div
            className="fixed inset-0 bg-stone-950/40 backdrop-blur-[3px]"
            onClick={() => setMobileMenuOpen(false)}
          />
          <div className="relative w-[88%] max-w-sm h-full bg-[var(--card)] border-r border-[var(--border)] flex flex-col z-10 rounded-r-3xl overflow-hidden shadow-2xl">
            <div className="px-5 py-4 border-b border-[var(--border)] bg-[var(--header-bg)] flex items-center justify-between">
              <div className="flex items-center gap-3 min-w-0">
                <div className="h-10 w-10 rounded-full bg-[var(--brand)] text-white flex items-center justify-center font-bold text-xs shrink-0">
                  TCP
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-bold truncate">{context.business.name}</p>
                  <p className="text-xs text-[var(--muted-foreground)] truncate">
                    {context.user.fullName} · {context.roleName}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="rounded-full p-2 bg-[var(--card)] border border-[var(--border)] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-5">
              {NAVIGATION_GROUPS.map((group) => (
                <div key={group.title}>
                  <p className="px-3 mb-2 text-[10px] font-bold tracking-wider text-[var(--muted-foreground)] uppercase">
                    {group.title}
                  </p>
                  <div className="space-y-1">
                    {group.items.map((item) => {
                      const Icon = item.icon;
                      const active = isActive(item.href);
                      return (
                        <Link
                          key={item.href}
                          href={item.href}
                          onClick={() => setMobileMenuOpen(false)}
                          className={cn(
                            "flex items-center justify-between rounded-full px-3.5 py-2.5 text-sm font-semibold transition-colors",
                            active
                              ? "bg-[var(--brand)] text-white"
                              : "text-[var(--foreground)] hover:bg-[var(--brand-soft)]"
                          )}
                        >
                          <span className="flex items-center gap-3">
                            <span
                              className={cn(
                                "h-8 w-8 rounded-full flex items-center justify-center",
                                active
                                  ? "bg-white/20 text-white"
                                  : "bg-[var(--brand-soft)] text-[var(--brand)]"
                              )}
                            >
                              <Icon className="h-4 w-4" />
                            </span>
                            {item.label}
                          </span>
                          <ChevronRight className="h-4 w-4 opacity-50" />
                        </Link>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>

            <div className="p-4 border-t border-[var(--border)] bg-[var(--header-bg)]/50">
              <form action={signOutAction}>
                <Button type="submit" variant="outline" className="w-full text-red-600">
                  <LogOut className="h-4 w-4" />
                  Cerrar sesión
                </Button>
              </form>
            </div>
          </div>
        </div>
      )}

      {/* Quick Exchange Rate Modal */}
      <RateModal
        open={rateModalOpen}
        onOpenChange={setRateModalOpen}
        businessId={context.business.id}
        currentRate={context.exchangeRate}
      />
    </div>
  );
}
