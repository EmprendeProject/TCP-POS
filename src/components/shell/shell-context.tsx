"use client";

import { createContext, useContext } from "react";
import { House, Package, ShoppingBag, Wallet, type LucideIcon } from "lucide-react";

export type ShellInfo = {
  businessName: string;
  userName: string;
  email: string;
  rate: number;
  rateUpdatedAt: string | null;
  cashOpen: boolean;
};

export type ShellApi = {
  info: ShellInfo;
  openMenu: () => void;
  openRate: () => void;
};

export const ShellContext = createContext<ShellApi | null>(null);

export function useShell(): ShellApi {
  const ctx = useContext(ShellContext);
  if (!ctx) throw new Error("useShell debe usarse dentro de <AppShell>");
  return ctx;
}

export type NavItem = { href: string; label: string; icon: LucideIcon };

export const NAV_ITEMS: NavItem[] = [
  { href: "/", label: "Inicio", icon: House },
  { href: "/vender", label: "Vender", icon: ShoppingBag },
  { href: "/caja", label: "Caja", icon: Wallet },
  { href: "/inventario", label: "Inventario", icon: Package },
];

export function isActivePath(pathname: string, href: string): boolean {
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
}
