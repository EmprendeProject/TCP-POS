"use server";

import { randomBytes } from "crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getAppContext } from "@/lib/context";
import {
  APP_PERMISSIONS,
  buildCustomPermissionsDiff,
  firstAllowedPath,
  hasPermission,
  isAppPermission,
  resolveEffectivePermissions,
  type PermissionCode,
} from "@/lib/permissions";
import { createAdminSupabaseClient, isAdminClientConfigured } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { INVITE_KEY_PREFIX, type StoredInvitePayload } from "./queries";

const permissionEnum = z.enum(APP_PERMISSIONS);

type RoleMeta = {
  id: string;
  code: string;
  name: string;
  basePermissions: string[];
};

async function loadRoleMeta(roleId: string): Promise<RoleMeta | null> {
  const supabase = await createServerSupabaseClient();
  const { data } = await supabase
    .from("roles")
    .select("id, code, name, role_permissions(permissions(code))")
    .eq("id", roleId)
    .maybeSingle();

  if (!data) return null;
  const row = data as unknown as {
    id: string;
    code: string;
    name: string;
    role_permissions: Array<{ permissions: { code: string } | null }> | null;
  };
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    basePermissions: (row.role_permissions ?? [])
      .map((rp) => rp.permissions?.code)
      .filter((c): c is string => typeof c === "string"),
  };
}

async function requireManageTeam() {
  const ctx = await getAppContext();
  if (!hasPermission(ctx.permissions, "employees.manage")) {
    throw new Error("No tienes permiso para administrar empleados y roles.");
  }
  return ctx;
}

const createDirectSchema = z.object({
  fullName: z.string().trim().min(2, "Ingresa el nombre del empleado.").max(120),
  email: z.string().trim().toLowerCase().email("Ingresa un correo válido."),
  password: z.string().min(6, "La contraseña debe tener al menos 6 caracteres.").max(72),
  phone: z.string().trim().max(40).optional(),
  roleId: z.string().uuid("Selecciona un rol."),
  permissions: z.array(permissionEnum).min(1, "Activa al menos un permiso para el empleado."),
});

export type CreateDirectResult = {
  error?: string;
  created?: {
    id: string;
    fullName: string;
    email: string;
    password: string;
    roleName: string;
    linkedExistingAccount: boolean;
  };
};

export async function createEmployeeDirectAction(
  input: z.infer<typeof createDirectSchema>
): Promise<CreateDirectResult> {
  const parsed = createDirectSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.errors[0]?.message ?? "Datos inválidos." };

  try {
    const ctx = await requireManageTeam();
    if (!isAdminClientConfigured()) {
      return {
        error:
          "Falta configurar SUPABASE_SECRET_KEY en el servidor para crear cuentas de empleados automáticamente.",
      };
    }

    const d = parsed.data;
    const role = await loadRoleMeta(d.roleId);
    if (!role) return { error: "El rol seleccionado no existe." };

    const supabase = await createServerSupabaseClient();
    const { data: dupEmail } = await supabase
      .from("employees")
      .select("id")
      .eq("business_id", ctx.businessId)
      .ilike("email", d.email)
      .maybeSingle();
    if (dupEmail) return { error: "Ya existe un empleado con ese correo en tu negocio." };

    const admin = createAdminSupabaseClient();
    let userId: string | null = null;
    let linkedExistingAccount = false;

    const { data: createdAuth, error: authError } = await admin.auth.admin.createUser({
      email: d.email,
      password: d.password,
      email_confirm: true,
      user_metadata: { full_name: d.fullName },
    });

    if (authError) {
      const msg = authError.message.toLowerCase();
      if (msg.includes("already") || msg.includes("registered")) {
        const { data: listData } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
        const existing = listData?.users?.find((u) => u.email?.toLowerCase() === d.email);
        if (!existing) return { error: `No se pudo vincular el correo: ${authError.message}` };
        userId = existing.id;
        linkedExistingAccount = true;
      } else {
        return { error: `No se pudo crear el acceso: ${authError.message}` };
      }
    } else if (createdAuth?.user) {
      userId = createdAuth.user.id;
    }

    if (!userId) return { error: "No se pudo obtener el identificador de usuario." };

    const { data: dupUser } = await supabase
      .from("employees")
      .select("id")
      .eq("business_id", ctx.businessId)
      .eq("user_id", userId)
      .maybeSingle();
    if (dupUser) return { error: "Ese usuario ya forma parte de tu equipo." };

    await admin.from("users_profile").upsert(
      {
        id: userId,
        full_name: d.fullName,
        phone: d.phone || null,
        default_business_id: ctx.businessId,
        default_branch_id: ctx.branchId,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "id" }
    );

    const customPermissions = buildCustomPermissionsDiff(role.basePermissions, d.permissions);
    const { data: inserted, error: empError } = await supabase
      .from("employees")
      .insert({
        business_id: ctx.businessId,
        branch_id: ctx.branchId,
        user_id: userId,
        role_id: role.id,
        full_name: d.fullName,
        position: role.name,
        email: d.email,
        phone: d.phone || null,
        custom_permissions_json: customPermissions,
        status: "active",
      })
      .select("id")
      .single();

    if (empError) return { error: empError.message };

    await supabase.from("audit_logs").insert({
      business_id: ctx.businessId,
      branch_id: ctx.branchId,
      actor_user_id: ctx.userId,
      action: "employee_created",
      entity_table: "employees",
      entity_id: inserted.id,
      new_data_json: { full_name: d.fullName, email: d.email, role: role.code },
    });

    revalidatePath("/", "layout");
    return {
      created: {
        id: inserted.id,
        fullName: d.fullName,
        email: d.email,
        password: d.password,
        roleName: role.name,
        linkedExistingAccount,
      },
    };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "No se pudo crear el empleado." };
  }
}

const updateEmployeeSchema = z.object({
  id: z.string().uuid(),
  fullName: z.string().trim().min(2, "Ingresa el nombre.").max(120),
  phone: z.string().trim().max(40).optional(),
  roleId: z.string().uuid("Selecciona un rol."),
  status: z.enum(["active", "suspended"]),
  permissions: z.array(permissionEnum).min(1, "Activa al menos un permiso."),
  newPassword: z.string().max(72).optional(),
});

export async function updateEmployeeAction(
  input: z.infer<typeof updateEmployeeSchema>
): Promise<{ error?: string }> {
  const parsed = updateEmployeeSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.errors[0]?.message ?? "Datos inválidos." };

  try {
    const ctx = await requireManageTeam();
    const d = parsed.data;
    if (d.newPassword && d.newPassword.length < 6) {
      return { error: "La nueva contraseña debe tener al menos 6 caracteres." };
    }

    const supabase = await createServerSupabaseClient();
    const [{ data: business }, { data: current }, role] = await Promise.all([
      supabase.from("businesses").select("owner_user_id").eq("id", ctx.businessId).maybeSingle(),
      supabase
        .from("employees")
        .select("id, user_id")
        .eq("id", d.id)
        .eq("business_id", ctx.businessId)
        .maybeSingle(),
      loadRoleMeta(d.roleId),
    ]);

    if (!current) return { error: "Empleado no encontrado." };
    if (!role) return { error: "El rol seleccionado no existe." };

    const targetIsOwner = Boolean(business?.owner_user_id && current.user_id === business.owner_user_id);
    if (targetIsOwner) {
      return { error: "El propietario del negocio siempre conserva acceso completo." };
    }

    if (current.user_id === ctx.userId && (d.status !== "active" || !d.permissions.includes("employees.manage"))) {
      return { error: "No puedes quitarte a ti mismo el acceso al equipo." };
    }

    const customPermissions = buildCustomPermissionsDiff(role.basePermissions, d.permissions);
    const { error } = await supabase
      .from("employees")
      .update({
        full_name: d.fullName,
        phone: d.phone || null,
        role_id: role.id,
        position: role.name,
        status: d.status,
        custom_permissions_json: customPermissions,
        updated_at: new Date().toISOString(),
      })
      .eq("id", d.id)
      .eq("business_id", ctx.businessId);
    if (error) return { error: error.message };

    if (d.newPassword && current.user_id) {
      if (!isAdminClientConfigured()) {
        return { error: "Datos guardados, pero falta SUPABASE_SECRET_KEY para cambiar contraseñas." };
      }
      const admin = createAdminSupabaseClient();
      const { error: pwErr } = await admin.auth.admin.updateUserById(current.user_id, {
        password: d.newPassword,
      });
      if (pwErr) return { error: `Permisos guardados, pero falló el cambio de clave: ${pwErr.message}` };
    }

    if (current.user_id && isAdminClientConfigured()) {
      const admin = createAdminSupabaseClient();
      await admin
        .from("users_profile")
        .update({ full_name: d.fullName, phone: d.phone || null, updated_at: new Date().toISOString() })
        .eq("id", current.user_id);
    }

    revalidatePath("/", "layout");
    return {};
  } catch (err) {
    return { error: err instanceof Error ? err.message : "No se pudieron guardar los cambios." };
  }
}

const createInviteSchema = z.object({
  employeeName: z.string().trim().max(100).optional(),
  roleId: z.string().uuid("Selecciona un rol."),
  permissions: z.array(permissionEnum).min(1, "Activa al menos un permiso."),
});

export async function createInviteAction(
  input: z.infer<typeof createInviteSchema>
): Promise<{ error?: string; token?: string; roleName?: string }> {
  const parsed = createInviteSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.errors[0]?.message ?? "Datos inválidos." };

  try {
    const ctx = await requireManageTeam();
    if (!isAdminClientConfigured()) {
      return {
        error: "Falta SUPABASE_SECRET_KEY en el servidor para activar enlaces de invitación.",
      };
    }

    const d = parsed.data;
    const role = await loadRoleMeta(d.roleId);
    if (!role) return { error: "El rol seleccionado no existe." };

    const token = randomBytes(18).toString("base64url");
    const now = new Date();
    const expires = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
    const customPermissions = buildCustomPermissionsDiff(role.basePermissions, d.permissions);

    const payload: StoredInvitePayload = {
      token,
      businessId: ctx.businessId,
      businessName: ctx.businessName,
      branchId: ctx.branchId,
      roleId: role.id,
      roleCode: role.code,
      roleName: role.name,
      employeeName: d.employeeName?.trim() || null,
      customPermissions,
      effectivePermissions: d.permissions,
      createdByName: ctx.fullName,
      createdAt: now.toISOString(),
      expiresAt: expires.toISOString(),
    };

    const supabase = await createServerSupabaseClient();
    const { error } = await supabase.from("configurations").insert({
      business_id: ctx.businessId,
      branch_id: null,
      key: `${INVITE_KEY_PREFIX}${token}`,
      value_json: payload,
      updated_by: ctx.userId,
    });
    if (error) return { error: error.message };

    revalidatePath("/equipo");
    return { token, roleName: role.name };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "No se pudo crear la invitación." };
  }
}

export async function revokeInviteAction(configId: string): Promise<{ error?: string }> {
  if (!z.string().uuid().safeParse(configId).success) return { error: "Invitación inválida." };

  try {
    const ctx = await requireManageTeam();
    const supabase = await createServerSupabaseClient();
    const { error } = await supabase
      .from("configurations")
      .delete()
      .eq("id", configId)
      .eq("business_id", ctx.businessId)
      .like("key", `${INVITE_KEY_PREFIX}%`);
    if (error) return { error: error.message };

    revalidatePath("/equipo");
    return {};
  } catch (err) {
    return { error: err instanceof Error ? err.message : "No se pudo revocar la invitación." };
  }
}

/* ---------- Auto-registro de empleado vía /unirme/[token] ---------- */

export type PublicInviteInfo = {
  token: string;
  businessId: string;
  businessName: string;
  roleName: string;
  employeeName: string | null;
  permissions: PermissionCode[];
  expiresAt: string;
};

export async function lookupInviteByToken(token: string): Promise<{
  configId: string;
  payload: StoredInvitePayload;
} | null> {
  if (!/^[A-Za-z0-9_-]{12,64}$/.test(token)) return null;
  if (!isAdminClientConfigured()) return null;

  const admin = createAdminSupabaseClient();
  const { data } = await admin
    .from("configurations")
    .select("id, value_json")
    .eq("key", `${INVITE_KEY_PREFIX}${token}`)
    .maybeSingle();

  if (!data) return null;
  const payload = data.value_json as Partial<StoredInvitePayload> | null;
  if (!payload?.token || !payload.businessId || !payload.roleId || !payload.expiresAt) return null;
  if (Date.parse(payload.expiresAt) <= Date.now()) return null;

  return { configId: data.id, payload: payload as StoredInvitePayload };
}

const acceptInviteSchema = z.object({
  token: z.string().min(12).max(64),
  fullName: z.string().trim().min(2, "Ingresa tu nombre completo.").max(120),
  email: z.string().trim().toLowerCase().email("Ingresa un correo válido."),
  password: z.string().min(6, "La contraseña debe tener al menos 6 caracteres.").max(72),
  phone: z.string().trim().max(40).optional(),
});

export async function acceptInviteAction(
  input: z.infer<typeof acceptInviteSchema>
): Promise<{ error?: string; redirectTo?: string }> {
  const parsed = acceptInviteSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.errors[0]?.message ?? "Revisa los datos ingresados." };

  if (!isAdminClientConfigured()) {
    return { error: "El servidor no tiene configurada la clave de invitaciones." };
  }

  const d = parsed.data;
  const found = await lookupInviteByToken(d.token);
  if (!found) {
    return { error: "Este enlace ya venció o fue utilizado. Pide uno nuevo a tu administrador." };
  }

  const { configId, payload } = found;
  const admin = createAdminSupabaseClient();
  const supabase = await createServerSupabaseClient();

  let userId: string | null = null;
  const { data: createdAuth, error: createErr } = await admin.auth.admin.createUser({
    email: d.email,
    password: d.password,
    email_confirm: true,
    user_metadata: { full_name: d.fullName },
  });

  if (createErr) {
    const msg = createErr.message.toLowerCase();
    if (msg.includes("already") || msg.includes("registered")) {
      // Si el correo ya existe, comprobamos la contraseña antes de vincular la cuenta.
      const { data: signedIn, error: signErr } = await supabase.auth.signInWithPassword({
        email: d.email,
        password: d.password,
      });
      if (signErr || !signedIn.user) {
        return { error: "Ese correo ya tiene cuenta. Ingresa tu contraseña actual para aceptar la invitación." };
      }
      userId = signedIn.user.id;
    } else {
      return { error: `No se pudo crear tu cuenta: ${createErr.message}` };
    }
  } else if (createdAuth?.user) {
    userId = createdAuth.user.id;
    const { error: signErr } = await supabase.auth.signInWithPassword({
      email: d.email,
      password: d.password,
    });
    if (signErr) {
      return { error: "Tu cuenta se creó, pero no se pudo iniciar sesión automáticamente. Entra desde /login." };
    }
  }

  if (!userId) return { error: "No se pudo completar el registro." };

  await admin.from("users_profile").upsert(
    {
      id: userId,
      full_name: d.fullName,
      phone: d.phone || null,
      default_business_id: payload.businessId,
      default_branch_id: payload.branchId,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "id" }
  );

  const { data: existingEmp } = await admin
    .from("employees")
    .select("id")
    .eq("business_id", payload.businessId)
    .eq("user_id", userId)
    .maybeSingle();

  if (existingEmp) {
    const { error: updErr } = await admin
      .from("employees")
      .update({
        role_id: payload.roleId,
        full_name: d.fullName,
        position: payload.roleName,
        email: d.email,
        phone: d.phone || null,
        custom_permissions_json: payload.customPermissions,
        status: "active",
        updated_at: new Date().toISOString(),
      })
      .eq("id", existingEmp.id);
    if (updErr) return { error: updErr.message };
  } else {
    const { error: insErr } = await admin.from("employees").insert({
      business_id: payload.businessId,
      branch_id: payload.branchId,
      user_id: userId,
      role_id: payload.roleId,
      full_name: d.fullName,
      position: payload.roleName,
      email: d.email,
      phone: d.phone || null,
      custom_permissions_json: payload.customPermissions,
      status: "active",
    });
    if (insErr) return { error: insErr.message };
  }

  // Invitación de un solo uso: la eliminamos al aceptarla.
  await admin.from("configurations").delete().eq("id", configId);

  const effective = Array.isArray(payload.effectivePermissions)
    ? payload.effectivePermissions.filter(isAppPermission)
    : resolveEffectivePermissions(false, [], payload.customPermissions);

  revalidatePath("/", "layout");
  return { redirectTo: firstAllowedPath(effective) ?? "/" };
}

export async function acceptInviteForCurrentUserAction(
  token: string
): Promise<{ error?: string; redirectTo?: string }> {
  if (!isAdminClientConfigured()) {
    return { error: "El servidor no tiene configurada la clave de invitaciones." };
  }

  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "Inicia sesión o completa el registro." };

  const found = await lookupInviteByToken(token);
  if (!found) {
    return { error: "Este enlace ya venció o fue utilizado." };
  }

  const { configId, payload } = found;
  const admin = createAdminSupabaseClient();

  const { data: biz } = await admin
    .from("businesses")
    .select("owner_user_id")
    .eq("id", payload.businessId)
    .maybeSingle();
  if (biz?.owner_user_id === user.id) {
    return { error: "Ya eres propietario de este negocio. Comparte este enlace con tu empleado." };
  }

  const { data: profile } = await admin
    .from("users_profile")
    .select("full_name, phone")
    .eq("id", user.id)
    .maybeSingle();

  const displayName =
    profile?.full_name ||
    (user.user_metadata?.full_name as string | undefined) ||
    payload.employeeName ||
    user.email?.split("@")[0] ||
    "Empleado";

  await admin.from("users_profile").upsert(
    {
      id: user.id,
      full_name: displayName,
      phone: profile?.phone ?? null,
      default_business_id: payload.businessId,
      default_branch_id: payload.branchId,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "id" }
  );

  const { data: existingEmp } = await admin
    .from("employees")
    .select("id")
    .eq("business_id", payload.businessId)
    .eq("user_id", user.id)
    .maybeSingle();

  if (existingEmp) {
    await admin
      .from("employees")
      .update({
        role_id: payload.roleId,
        position: payload.roleName,
        custom_permissions_json: payload.customPermissions,
        status: "active",
        updated_at: new Date().toISOString(),
      })
      .eq("id", existingEmp.id);
  } else {
    const { error: insErr } = await admin.from("employees").insert({
      business_id: payload.businessId,
      branch_id: payload.branchId,
      user_id: user.id,
      role_id: payload.roleId,
      full_name: displayName,
      position: payload.roleName,
      email: user.email ?? null,
      phone: profile?.phone ?? null,
      custom_permissions_json: payload.customPermissions,
      status: "active",
    });
    if (insErr) return { error: insErr.message };
  }

  await admin.from("configurations").delete().eq("id", configId);

  const effective = Array.isArray(payload.effectivePermissions)
    ? payload.effectivePermissions.filter(isAppPermission)
    : resolveEffectivePermissions(false, [], payload.customPermissions);

  revalidatePath("/", "layout");
  return { redirectTo: firstAllowedPath(effective) ?? "/" };
}

export async function signOutForInviteAction(token: string) {
  const supabase = await createServerSupabaseClient();
  await supabase.auth.signOut();
  revalidatePath("/", "layout");
  const safeToken = /^[A-Za-z0-9_-]{12,64}$/.test(token) ? token : "";
  redirect(safeToken ? `/unirme/${safeToken}` : "/login");
}
