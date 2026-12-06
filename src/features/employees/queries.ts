import type { AppContext } from "@/lib/context";
import {
  PREFERRED_ROLE_ORDER,
  ROLE_SUMMARY,
  isAppPermission,
  resolveEffectivePermissions,
  type PermissionCode,
} from "@/lib/permissions";
import { isAdminClientConfigured } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export const INVITE_KEY_PREFIX = "employee_invite_";

export type RoleOption = {
  id: string;
  code: string;
  name: string;
  description: string;
  permissions: PermissionCode[];
};

export type TeamMember = {
  id: string;
  userId: string | null;
  fullName: string;
  email: string | null;
  phone: string | null;
  position: string;
  status: "active" | "inactive" | "suspended";
  roleId: string;
  roleCode: string;
  roleName: string;
  isOwner: boolean;
  isSelf: boolean;
  permissions: PermissionCode[];
  createdAt: string;
};

export type PendingInvite = {
  configId: string;
  token: string;
  roleId: string;
  roleCode: string;
  roleName: string;
  employeeName: string | null;
  permissions: PermissionCode[];
  createdAt: string;
  expiresAt: string;
};

export type EmployeesData = {
  members: TeamMember[];
  roles: RoleOption[];
  invites: PendingInvite[];
  adminConfigured: boolean;
};

type RoleRow = {
  id: string;
  code: string;
  name: string;
  description: string | null;
  role_permissions: Array<{ permissions: { code: string } | null }> | null;
};

type EmployeeRow = {
  id: string;
  user_id: string | null;
  role_id: string;
  full_name: string;
  email: string | null;
  phone: string | null;
  position: string;
  status: "active" | "inactive" | "suspended";
  custom_permissions_json: unknown;
  created_at: string;
  roles: {
    code: string;
    name: string;
    role_permissions: Array<{ permissions: { code: string } | null }> | null;
  } | null;
};

type ConfigInviteRow = {
  id: string;
  key: string;
  value_json: unknown;
};

export type StoredInvitePayload = {
  token: string;
  businessId: string;
  businessName: string;
  branchId: string;
  roleId: string;
  roleCode: string;
  roleName: string;
  employeeName: string | null;
  customPermissions: string[];
  effectivePermissions: PermissionCode[];
  createdByName: string;
  createdAt: string;
  expiresAt: string;
};

export async function getEmployeesData(ctx: AppContext): Promise<EmployeesData> {
  const supabase = await createServerSupabaseClient();

  const [businessRes, rolesRes, employeesRes, invitesRes] = await Promise.all([
    supabase.from("businesses").select("owner_user_id").eq("id", ctx.businessId).maybeSingle(),
    supabase
      .from("roles")
      .select("id, code, name, description, role_permissions(permissions(code))")
      .eq("is_system", true),
    supabase
      .from("employees")
      .select(
        "id, user_id, role_id, full_name, email, phone, position, status, custom_permissions_json, created_at, roles(code, name, role_permissions(permissions(code)))"
      )
      .eq("business_id", ctx.businessId)
      .order("created_at"),
    supabase
      .from("configurations")
      .select("id, key, value_json")
      .eq("business_id", ctx.businessId)
      .is("branch_id", null)
      .like("key", `${INVITE_KEY_PREFIX}%`)
      .order("updated_at", { ascending: false }),
  ]);

  const ownerUserId = businessRes.data?.owner_user_id ?? null;

  const roleMap = new Map<string, RoleOption>();
  for (const r of (rolesRes.data ?? []) as unknown as RoleRow[]) {
    const perms = (r.role_permissions ?? [])
      .map((rp) => rp.permissions?.code)
      .filter((c): c is PermissionCode => typeof c === "string" && isAppPermission(c));
    roleMap.set(r.code, {
      id: r.id,
      code: r.code,
      name: r.name,
      description: ROLE_SUMMARY[r.code] ?? r.description ?? "",
      permissions: perms,
    });
  }

  const roles: RoleOption[] = PREFERRED_ROLE_ORDER.map((code) => roleMap.get(code)).filter(
    (r): r is RoleOption => Boolean(r)
  );

  const members: TeamMember[] = ((employeesRes.data ?? []) as unknown as EmployeeRow[]).map((e) => {
    const isOwner = Boolean(ownerUserId && e.user_id === ownerUserId);
    const rolePerms = (e.roles?.role_permissions ?? [])
      .map((rp) => rp.permissions?.code)
      .filter((c): c is string => typeof c === "string");
    return {
      id: e.id,
      userId: e.user_id,
      fullName: e.full_name,
      email: e.email,
      phone: e.phone,
      position: e.position,
      status: e.status,
      roleId: e.role_id,
      roleCode: isOwner ? "superadmin" : (e.roles?.code ?? "seller"),
      roleName: isOwner ? "Propietario" : (e.roles?.name ?? "Empleado"),
      isOwner,
      isSelf: e.user_id === ctx.userId,
      permissions: resolveEffectivePermissions(isOwner, rolePerms, e.custom_permissions_json),
      createdAt: e.created_at,
    };
  });

  // Dueño primero, luego activos, luego pausados.
  members.sort((a, b) => {
    if (a.isOwner !== b.isOwner) return a.isOwner ? -1 : 1;
    if (a.status !== b.status) return a.status === "active" ? -1 : 1;
    return a.fullName.localeCompare(b.fullName, "es");
  });

  const now = Date.now();
  const invites: PendingInvite[] = [];
  for (const row of (invitesRes.data ?? []) as ConfigInviteRow[]) {
    const payload = row.value_json as Partial<StoredInvitePayload> | null;
    if (!payload?.token || !payload.expiresAt || !payload.roleId) continue;
    if (Date.parse(payload.expiresAt) <= now) continue;
    invites.push({
      configId: row.id,
      token: payload.token,
      roleId: payload.roleId,
      roleCode: payload.roleCode ?? "cashier",
      roleName: payload.roleName ?? "Empleado",
      employeeName: payload.employeeName ?? null,
      permissions: Array.isArray(payload.effectivePermissions)
        ? payload.effectivePermissions.filter(isAppPermission)
        : [],
      createdAt: payload.createdAt ?? new Date().toISOString(),
      expiresAt: payload.expiresAt,
    });
  }

  return {
    members,
    roles,
    invites,
    adminConfigured: isAdminClientConfigured(),
  };
}
