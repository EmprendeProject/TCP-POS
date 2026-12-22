import { cache } from "react";
import { redirect } from "next/navigation";
import {
  AUTO_RATE_CONFIG_KEY,
  parseAutoRateConfig,
  type AutoRateConfig,
} from "@/features/settings/rates";
import {
  firstAllowedPath,
  hasPermission,
  resolveEffectivePermissions,
  type PermissionCode,
} from "@/lib/permissions";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export type OpenSession = {
  id: string;
  cashRegisterId: string;
  openedAt: string;
  openingUsd: number;
  openingVes: number;
};

export type AppContext = {
  userId: string;
  email: string;
  fullName: string;
  phone: string | null;
  avatarUrl: string | null;
  businessId: string;
  businessName: string;
  businessSlug: string;
  businessLogoUrl: string | null;
  businessTaxId: string | null;
  businessPhone: string | null;
  businessAddress: string | null;
  brandColor: string | null;
  branchId: string;
  branchName: string;
  warehouseId: string | null;
  rate: number;
  rateUpdatedAt: string | null;
  autoRate: AutoRateConfig;
  openSession: OpenSession | null;
  isOwner: boolean;
  canManageBusiness: boolean;
  roleCode: string;
  roleName: string;
  permissions: PermissionCode[];
};

type EmployeeContextRow = {
  id: string;
  custom_permissions_json: unknown;
  roles: {
    code: string;
    name: string;
    role_permissions: Array<{ permissions: { code: string } | null }> | null;
  } | null;
};

/**
 * Contexto del usuario autenticado: negocio, sucursal, almacén, tasa, rol, permisos y caja abierta.
 * `cache` evita repetir las consultas entre el layout y la página en un mismo request.
 */
export const getAppContext = cache(async (): Promise<AppContext> => {
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const [{ data: profile }, { data: businesses }] = await Promise.all([
    supabase
      .from("users_profile")
      .select("full_name, phone, avatar_url, default_business_id, default_branch_id")
      .eq("id", user.id)
      .maybeSingle(),
    supabase
      .from("businesses")
      .select("id, name, slug, owner_user_id, logo_url, tax_id, phone, address, branding_json")
      .eq("is_active", true)
      .order("created_at"),
  ]);

  if (!businesses || businesses.length === 0) redirect("/onboarding");

  const business = businesses.find((b) => b.id === profile?.default_business_id) ?? businesses[0];
  const isOwner = business.owner_user_id === user.id;

  const { data: branches } = await supabase
    .from("branches")
    .select("id, name")
    .eq("business_id", business.id)
    .eq("is_active", true)
    .order("is_main", { ascending: false })
    .order("created_at");

  const branch = branches?.find((b) => b.id === profile?.default_branch_id) ?? branches?.[0];
  if (!branch) {
    throw new Error("Tu negocio no tiene sucursales activas.");
  }

  const [{ data: warehouse }, { data: rate }, { data: session }, { data: autoRateRow }, { data: employeeRow }] =
    await Promise.all([
      supabase
        .from("warehouses")
        .select("id")
        .eq("branch_id", branch.id)
        .eq("is_active", true)
        .order("is_default", { ascending: false })
        .limit(1)
        .maybeSingle(),
      supabase
        .from("exchange_rates")
        .select("rate, effective_at")
        .eq("business_id", business.id)
        .eq("is_active", true)
        .order("effective_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
      supabase
        .from("cash_sessions")
        .select("id, cash_register_id, opened_at, opening_usd, opening_ves")
        .eq("business_id", business.id)
        .eq("branch_id", branch.id)
        .eq("status", "open")
        .order("opened_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
      supabase
        .from("configurations")
        .select("value_json")
        .eq("business_id", business.id)
        .is("branch_id", null)
        .eq("key", AUTO_RATE_CONFIG_KEY)
        .maybeSingle(),
      supabase
        .from("employees")
        .select("id, custom_permissions_json, roles(code, name, role_permissions(permissions(code)))")
        .eq("business_id", business.id)
        .eq("user_id", user.id)
        .eq("status", "active")
        .order("created_at")
        .limit(1)
        .maybeSingle(),
    ]);

  const emp = employeeRow as unknown as EmployeeContextRow | null;
  const rolePerms = (emp?.roles?.role_permissions ?? [])
    .map((rp) => rp.permissions?.code)
    .filter((c): c is string => typeof c === "string");

  const permissions = resolveEffectivePermissions(isOwner, rolePerms, emp?.custom_permissions_json);
  const roleCode = isOwner ? "superadmin" : (emp?.roles?.code ?? "seller");
  const branding = business.branding_json as { primaryColor?: unknown } | null;
  const brandColor = typeof branding?.primaryColor === "string" ? branding.primaryColor : null;

  return {
    userId: user.id,
    email: user.email ?? "",
    fullName:
      profile?.full_name || (user.user_metadata?.full_name as string | undefined) || user.email?.split("@")[0] || "Usuario",
    phone: profile?.phone ?? null,
    avatarUrl: profile?.avatar_url ?? null,
    businessId: business.id,
    businessName: business.name,
    businessSlug: business.slug,
    businessLogoUrl: business.logo_url ?? null,
    businessTaxId: business.tax_id ?? null,
    businessPhone: business.phone ?? null,
    businessAddress: business.address ?? null,
    brandColor,
    branchId: branch.id,
    branchName: branch.name,
    warehouseId: warehouse?.id ?? null,
    rate: Number(rate?.rate ?? 0),
    rateUpdatedAt: rate?.effective_at ?? null,
    autoRate: parseAutoRateConfig(autoRateRow?.value_json),
    openSession: session
      ? {
          id: session.id,
          cashRegisterId: session.cash_register_id,
          openedAt: session.opened_at,
          openingUsd: Number(session.opening_usd),
          openingVes: Number(session.opening_ves),
        }
      : null,
    isOwner,
    canManageBusiness: isOwner || roleCode === "superadmin" || roleCode === "admin",
    roleCode,
    roleName: isOwner ? "Propietario" : (emp?.roles?.name ?? "Empleado"),
    permissions,
  };
});

/** Redirige al primer módulo permitido si el usuario intenta entrar a una ruta sin permiso. */
export function requirePagePermission(ctx: AppContext, code: PermissionCode) {
  if (hasPermission(ctx.permissions, code)) return;
  const fallback = firstAllowedPath(ctx.permissions);
  if (fallback) redirect(fallback);
  throw new Error("Tu cuenta no tiene permisos activos en este negocio. Pide acceso al administrador.");
}

export function firstName(fullName: string): string {
  return fullName.trim().split(/\s+/)[0] ?? fullName;
}
