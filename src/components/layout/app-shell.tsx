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

  // Apply business primary brand color dynamically
  useEffect(() => {
    const primary = context.business.branding_json?.primaryColor || "#EA580C";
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

  return (
    <div className="min-h-screen flex bg-[var(--background)] text-[var(--foreground)]">
      {/* Desktop Collapsible Sidebar */}
      <aside
        className={cn(
          "hidden lg:flex flex-col fixed inset-y-0 left-0 z-30 border-r border-[var(--border)] bg-[var(--card)] transition-all duration-200",
          collapsed ? "w-[72px]" : "w-[256px]"
        )}
      >
        {/* Brand Header */}
        <div className="h-15 flex items-center justify-between px-3.5 border-b border-[var(--border)] shrink-0">
          <Link
            href="/"
            className="flex items-center gap-2.5 min-w-0 overflow-hidden"
          >
            <div className="h-9 w-9 shrink-0 rounded-xl bg-[var(--brand)] text-white flex items-center justify-center font-bold text-sm shadow-xs">
              TCP
            </div>
            {!collapsed && (
              <div className="min-w-0">
                <p className="text-sm font-bold tracking-tight truncate">
                  {context.business.name}
                </p>
                <p className="text-[11px] text-[var(--muted-foreground)] truncate">
                  TCP POS · {context.roleName}
                </p>
              </div>
            )}
          </Link>
          {!collapsed && (
            <button
              type="button"
              onClick={toggleSidebar}
              className="rounded-lg p-1.5 text-[var(--muted-foreground)] hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
              title="Colapsar menú"
            >
              <PanelLeftClose className="h-4 w-4" />
            </button>
          )}
        </div>

        {/* Navigation Groups */}
        <nav className="flex-1 overflow-y-auto px-2.5 py-3 space-y-5">
          {NAVIGATION_GROUPS.map((group) => (
            <div key={group.title}>
              {!collapsed ? (
                <p className="px-2.5 mb-1.5 text-[10px] font-semibold tracking-wider text-[var(--muted-foreground)] uppercase">
                  {group.title}
                </p>
              ) : (
                <div className="my-2 mx-2 border-t border-[var(--border)] first:hidden" />
              )}
              <ul className="space-y-0.5">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const active = isActive(item.href);
                  return (
                    <li key={item.href}>
                      <Link
                        href={item.href}
                        title={collapsed ? item.label : undefined}
                        className={cn(
                          "flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] font-medium transition-colors",
                          collapsed && "justify-center px-0",
                          active
                            ? "bg-[color-mix(in_srgb,var(--brand)_12%,transparent)] text-[var(--brand)]"
                            : "text-[var(--muted-foreground)] hover:bg-zinc-100 hover:text-[var(--foreground)] dark:hover:bg-zinc-800/70"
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
        <div className="p-2.5 border-t border-[var(--border)] shrink-0">
          {collapsed ? (
            <button
              type="button"
              onClick={toggleSidebar}
              className="w-full flex items-center justify-center rounded-lg p-2 text-[var(--muted-foreground)] hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
              title="Expandir menú"
            >
              <PanelLeftOpen className="h-4 w-4" />
            </button>
          ) : (
            <div className="flex items-center justify-between gap-2 px-1.5 py-1">
              <div className="min-w-0">
                <p className="text-xs font-medium truncate">
                  {context.user.fullName}
                </p>
                <p className="text-[11px] text-[var(--muted-foreground)] truncate">
                  {context.user.email}
                </p>
              </div>
              <form action={signOutAction}>
                <button
                  type="submit"
                  className="rounded-lg p-1.5 text-[var(--muted-foreground)] hover:bg-red-500/10 hover:text-red-600 cursor-pointer"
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
          collapsed ? "lg:pl-[72px]" : "lg:pl-[256px]"
        )}
      >
        {/* Demo Mode Explicit Banner */}
        {context.business.is_demo && (
          <div className="bg-amber-500/15 border-b border-amber-500/30 px-4 py-1.5 flex items-center justify-between text-xs text-amber-800 dark:text-amber-300">
            <div className="flex items-center gap-2 font-medium">
              <FlaskConical className="h-3.5 w-3.5 shrink-0" />
              <span>
                ENTORNO CON DATOS DE DEMOSTRACIÓN — Separados y removibles desde Configuración.
              </span>
            </div>
            <Link
              href="/settings"
              className="font-semibold underline underline-offset-2 shrink-0 ml-2"
            >
              Gestionar
            </Link>
          </div>
        )}

        {/* Sticky Top Bar */}
        <header className="sticky top-0 z-20 h-15 border-b border-[var(--border)] bg-[var(--card)]/90 backdrop-blur-md px-4 lg:px-6 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            {/* Mobile brand logo */}
            <Link
              href="/"
              className="lg:hidden h-8 w-8 shrink-0 rounded-lg bg-[var(--brand)] text-white flex items-center justify-center font-bold text-xs"
            >
              TCP
            </Link>

            {/* Branch Switcher */}
            <div className="flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--background)] px-2.5 py-1.5 text-xs">
              <Building2 className="h-3.5 w-3.5 text-[var(--muted-foreground)] shrink-0" />
              {context.branches.length > 1 ? (
                <select
                  aria-label="Seleccionar sucursal"
                  value={context.branch.id}
                  disabled={switchingBranch}
                  onChange={(e) => handleBranchChange(e.target.value)}
                  className="bg-transparent font-medium focus:outline-none max-w-[140px] sm:max-w-[200px] truncate cursor-pointer"
                >
                  {context.branches.map((br) => (
                    <option key={br.id} value={br.id}>
                      {br.name}
                    </option>
                  ))}
                </select>
              ) : (
                <span className="font-medium truncate max-w-[140px] sm:max-w-[200px]">
                  {context.branch.name}
                </span>
              )}
            </div>

            {/* Cash Status Pill */}
            <Link href="/finance/accounts" className="hidden sm:inline-flex">
              <Badge
                variant={context.openCashSession ? "success" : "warning"}
                className="cursor-pointer py-1"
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
              className="flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--background)] px-2.5 py-1.5 text-xs font-medium hover:border-[var(--brand)] transition-colors cursor-pointer"
              title="Actualizar tasa de cambio BCV / Manual"
            >
              <DollarSign className="h-3.5 w-3.5 text-[var(--brand)]" />
              <span className="hidden sm:inline text-[var(--muted-foreground)]">
                {context.exchangeRate.source === "custom_manual" ? "Tasa:" : "BCV:"}
              </span>
              <span className="tabular-nums font-semibold">
                Bs. {formatRate(context.exchangeRate.rate)}
              </span>
            </button>

            {/* Notifications shortcut */}
            <Link
              href="/automations"
              className="relative rounded-lg p-2 text-[var(--muted-foreground)] hover:bg-zinc-100 dark:hover:bg-zinc-800"
              title="Alertas y notificaciones"
            >
              <Bell className="h-4 w-4" />
              {context.unreadNotifications > 0 && (
                <span className="absolute -top-0.5 -right-0.5 h-4 min-w-4 px-1 rounded-full bg-red-600 text-[10px] font-bold text-white flex items-center justify-center tabular-nums">
                  {context.unreadNotifications > 9 ? "9+" : context.unreadNotifications}
                </span>
              )}
            </Link>

            {/* Theme toggle */}
            {mounted && (
              <button
                type="button"
                onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
                className="rounded-lg p-2 text-[var(--muted-foreground)] hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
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

        {/* Main Workspace Container */}
        <main className="flex-1 p-4 lg:p-6 pb-24 lg:pb-8 max-w-[1600px] w-full mx-auto">
          {children}
        </main>
      </div>

      {/* Mobile Bottom Navigation Bar (Native App Feel) */}
      <nav className="lg:hidden fixed bottom-0 inset-x-0 z-30 border-t border-[var(--border)] bg-[var(--card)]/95 backdrop-blur-md px-2 py-1.5 pb-[max(0.375rem,env(safe-area-inset-bottom))]">
        <div className="grid grid-cols-5 gap-1">
          {MOBILE_NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = isActive(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  "flex flex-col items-center justify-center gap-0.5 rounded-lg py-1.5 min-h-[44px] text-[11px] font-medium transition-colors",
                  active
                    ? "text-[var(--brand)]"
                    : "text-[var(--muted-foreground)]"
                )}
              >
                <Icon className="h-5 w-5" />
                <span>{item.label}</span>
              </Link>
            );
          })}
          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            className="flex flex-col items-center justify-center gap-0.5 rounded-lg py-1.5 min-h-[44px] text-[11px] font-medium text-[var(--muted-foreground)] cursor-pointer"
          >
            <Menu className="h-5 w-5" />
            <span>Menú</span>
          </button>
        </div>
      </nav>

      {/* Mobile Full Navigation Drawer */}
      {mobileMenuOpen && (
        <div className="lg:hidden fixed inset-0 z-50 flex">
          <div
            className="fixed inset-0 bg-black/50 backdrop-blur-[2px]"
            onClick={() => setMobileMenuOpen(false)}
          />
          <div className="relative ml-auto w-[85%] max-w-xs h-full bg-[var(--card)] border-l border-[var(--border)] flex flex-col z-10">
            <div className="h-15 px-4 border-b border-[var(--border)] flex items-center justify-between">
              <div>
                <p className="text-sm font-bold">{context.business.name}</p>
                <p className="text-xs text-[var(--muted-foreground)]">
                  {context.user.fullName} · {context.roleName}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="rounded-lg p-2 hover:bg-zinc-100 dark:hover:bg-zinc-800"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-5">
              {NAVIGATION_GROUPS.map((group) => (
                <div key={group.title}>
                  <p className="px-2 mb-1.5 text-[10px] font-semibold tracking-wider text-[var(--muted-foreground)] uppercase">
                    {group.title}
                  </p>
                  <div className="space-y-0.5">
                    {group.items.map((item) => {
                      const Icon = item.icon;
                      const active = isActive(item.href);
                      return (
                        <Link
                          key={item.href}
                          href={item.href}
                          onClick={() => setMobileMenuOpen(false)}
                          className={cn(
                            "flex items-center justify-between rounded-lg px-3 py-2.5 text-sm font-medium",
                            active
                              ? "bg-[color-mix(in_srgb,var(--brand)_12%,transparent)] text-[var(--brand)]"
                              : "text-[var(--foreground)] hover:bg-zinc-100 dark:hover:bg-zinc-800"
                          )}
                        >
                          <span className="flex items-center gap-3">
                            <Icon className="h-4 w-4" />
                            {item.label}
                          </span>
                          <ChevronRight className="h-3.5 w-3.5 opacity-40" />
                        </Link>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>

            <div className="p-4 border-t border-[var(--border)]">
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
