"use client";

import { createContext, useContext } from "react";
import { BookOpen, House, Package, ShoppingBag, Users, Wallet, type LucideIcon } from "lucide-react";
import type { AutoRateConfig } from "@/features/settings/rates";
import type { PermissionCode } from "@/lib/permissions";

export type ShellInfo = {
  businessName: string;
  businessLogoUrl: string | null;
  businessTaxId: string | null;
  businessPhone: string | null;
  businessAddress: string | null;
  brandColor: string;
  branchName: string;
  userName: string;
  userPhone: string | null;
  avatarUrl: string | null;
  email: string;
  roleName: string;
  canManageBusiness: boolean;
  permissions: PermissionCode[];
  rate: number;
  rateUpdatedAt: string | null;
  autoRate: AutoRateConfig;
  cashOpen: boolean;
  aiConfigured: boolean;
};

export type ShellApi = {
  info: ShellInfo;
  openMenu: () => void;
  openRate: () => void;
  openProfile: () => void;
};

export const ShellContext = createContext<ShellApi | null>(null);

export function useShell(): ShellApi {
  const ctx = useContext(ShellContext);
  if (!ctx) throw new Error("useShell debe usarse dentro de <AppShell>");
  return ctx;
}

export type NavItem = {
  href: string;
  label: string;
  icon: LucideIcon;
  permission: PermissionCode;
  /** Si es false, se muestra en escritorio y en el menú administrativo, sin ocupar el dock móvil. */
  inMobileDock?: boolean;
};

export const NAV_ITEMS: NavItem[] = [
  { href: "/", label: "Inicio", icon: House, permission: "dashboard.view" },
  { href: "/vender", label: "Vender", icon: ShoppingBag, permission: "pos.sell" },
  { href: "/caja", label: "Caja", icon: Wallet, permission: "cash.operate" },
  { href: "/inventario", label: "Inventario", icon: Package, permission: "inventory.view" },
  { href: "/catalogo", label: "Catálogo", icon: BookOpen, permission: "inventory.view", inMobileDock: false },
  { href: "/equipo", label: "Equipo", icon: Users, permission: "employees.manage", inMobileDock: false },
];

export function isActivePath(pathname: string, href: string): boolean {
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
}
