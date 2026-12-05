"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getAppContext } from "@/lib/auth/context";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import {
  createAdminSupabaseClient,
  isAdminClientConfigured,
} from "@/lib/supabase/admin";
import { slugify } from "@/lib/utils";

async function requireEmployeesManage(businessId: string) {
  const ctx = await getAppContext();
  if (ctx.business.id !== businessId) {
    throw new Error("Contexto de negocio inválido");
  }
  const allowed =
    ctx.roleCode === "superadmin" ||
    ctx.roleCode === "admin" ||
    ctx.permissions.includes("employees.manage");
  if (!allowed) {
    throw new Error("No tienes permisos para administrar trabajadores y roles");
  }
  return ctx;
}

const saveEmployeeSchema = z.object({
  id: z.string().uuid().optional(),
  businessId: z.string().uuid(),
  branchId: z.string().uuid().nullable().optional(),
  roleId: z.string().uuid("Selecciona un rol"),
  fullName: z.string().min(2, "Ingresa el nombre completo").max(120),
  documentId: z.string().max(40).optional(),
  position: z.string().min(2, "Ingresa el cargo").max(80),
  phone: z.string().max(40).optional(),
  email: z.string().email("Correo inválido").optional().or(z.literal("")),
  hireDate: z.string().optional(),
  baseSalaryUsd: z.coerce.number().min(0).default(0),
  commissionRatePct: z.coerce.number().min(0).max(100).default(0),
  status: z.enum(["active", "inactive", "suspended"]).default("active"),
  customPermissions: z.array(z.string()).default([]),
  createLoginAccess: z.boolean().default(false),
  tempPassword: z.string().optional(),
});

export async function saveEmployeeAction(
  input: z.infer<typeof saveEmployeeSchema>
) {
  const parsed = saveEmployeeSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.errors[0]?.message ?? "Datos del trabajador inválidos" };
  }

  try {
    const ctx = await requireEmployeesManage(parsed.data.businessId);
    const supabase = await createServerSupabaseClient();
    const d = parsed.data;
    const cleanEmail = d.email?.trim().toLowerCase() || null;
    const targetBranchId = d.branchId || ctx.branch.id;

    let linkedUserId: string | null | undefined = undefined;

    // Optional: Provision real Supabase Auth login account for this worker
    if (d.createLoginAccess) {
      if (!cleanEmail) {
        return { error: "Debes indicar un correo electrónico para crear el acceso al sistema" };
      }
      if (!d.tempPassword || d.tempPassword.length < 6) {
        return {
          error: "La contraseña inicial debe tener al menos 6 caracteres",
        };
      }
      if (!isAdminClientConfigured()) {
        return {
          error:
            "Falta SUPABASE_SECRET_KEY en el servidor para crear accesos automáticamente.",
        };
      }

      const admin = createAdminSupabaseClient();
      const { data: createdAuth, error: authErr } =
        await admin.auth.admin.createUser({
          email: cleanEmail,
          password: d.tempPassword,
          email_confirm: true,
          user_metadata: {
            full_name: d.fullName.trim(),
          },
        });

      if (authErr) {
        // If email already exists in auth, look up user so we can link them cleanly
        if (
          authErr.message.toLowerCase().includes("already") ||
          authErr.message.toLowerCase().includes("registered")
        ) {
          const { data: listData } = await admin.auth.admin.listUsers({
            page: 1,
            perPage: 1000,
          });
          const existing = listData?.users?.find(
            (u) => u.email?.toLowerCase() === cleanEmail
          );
          if (!existing) {
            return { error: `Error al crear acceso: ${authErr.message}` };
          }
          linkedUserId = existing.id;
        } else {
          return { error: `Error al crear acceso: ${authErr.message}` };
        }
      } else if (createdAuth?.user) {
        linkedUserId = createdAuth.user.id;
      }

      if (linkedUserId) {
        await admin.from("users_profile").upsert(
          {
            id: linkedUserId,
            full_name: d.fullName.trim(),
            phone: d.phone?.trim() || null,
            default_business_id: d.businessId,
            default_branch_id: targetBranchId,
            updated_at: new Date().toISOString(),
          },
          { onConflict: "id" }
        );
      }
    }

    const payload: Record<string, unknown> = {
      business_id: d.businessId,
      branch_id: targetBranchId,
      role_id: d.roleId,
      full_name: d.fullName.trim(),
      document_id: d.documentId?.trim() || null,
      position: d.position.trim(),
      phone: d.phone?.trim() || null,
      email: cleanEmail,
      hire_date: d.hireDate || new Date().toISOString().slice(0, 10),
      base_salary_usd: d.baseSalaryUsd,
      commission_rate_pct: d.commissionRatePct,
      custom_permissions_json: d.customPermissions,
      status: d.status,
      updated_at: new Date().toISOString(),
    };

    if (linkedUserId) {
      payload.user_id = linkedUserId;
    }

    if (d.id) {
      const { error } = await supabase
        .from("employees")
        .update(payload)
        .eq("id", d.id)
        .eq("business_id", d.businessId);
      if (error) return { error: error.message };

      await supabase.from("audit_logs").insert({
        business_id: d.businessId,
        branch_id: targetBranchId,
        actor_user_id: ctx.user.id,
        action: "employee_updated",
        entity_table: "employees",
        entity_id: d.id,
        new_data_json: {
          full_name: d.fullName,
          role_id: d.roleId,
          status: d.status,
          login_provisioned: Boolean(linkedUserId),
        },
      });
    } else {
      const { data: inserted, error } = await supabase
        .from("employees")
        .insert(payload)
        .select("id")
        .single();
      if (error) return { error: error.message };

      await supabase.from("audit_logs").insert({
        business_id: d.businessId,
        branch_id: targetBranchId,
        actor_user_id: ctx.user.id,
        action: "employee_created",
        entity_table: "employees",
        entity_id: inserted?.id ?? null,
        new_data_json: {
          full_name: d.fullName,
          position: d.position,
          role_id: d.roleId,
          login_provisioned: Boolean(linkedUserId),
        },
      });
    }

    revalidatePath("/employees");
    return {
      success: true,
      loginCreated: Boolean(linkedUserId),
    };
  } catch (err) {
    return {
      error: err instanceof Error ? err.message : "Error guardando trabajador",
    };
  }
}

export async function toggleEmployeeStatusAction(input: {
  businessId: string;
  employeeId: string;
  status: "active" | "inactive" | "suspended";
}) {
  try {
    const ctx = await requireEmployeesManage(input.businessId);
    const supabase = await createServerSupabaseClient();

    const { error } = await supabase
      .from("employees")
      .update({ status: input.status, updated_at: new Date().toISOString() })
      .eq("id", input.employeeId)
      .eq("business_id", input.businessId);

    if (error) return { error: error.message };

    await supabase.from("audit_logs").insert({
      business_id: input.businessId,
      branch_id: ctx.branch.id,
      actor_user_id: ctx.user.id,
      action: "employee_status_changed",
      entity_table: "employees",
      entity_id: input.employeeId,
      new_data_json: { status: input.status },
    });

    revalidatePath("/employees");
    return { success: true };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Error actualizando estado" };
  }
}

const customRoleSchema = z.object({
  id: z.string().uuid().optional(),
  businessId: z.string().uuid(),
  name: z.string().min(2, "Nombre de rol requerido").max(60),
  description: z.string().max(200).optional(),
  permissionIds: z.array(z.string().uuid()).min(1, "Selecciona al menos un permiso"),
});

export async function saveCustomRoleAction(
  input: z.infer<typeof customRoleSchema>
) {
  const parsed = customRoleSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.errors[0]?.message ?? "Datos de rol inválidos" };
  }

  try {
    const ctx = await requireEmployeesManage(parsed.data.businessId);
    const supabase = await createServerSupabaseClient();
    const d = parsed.data;

    let roleId = d.id;

    if (roleId) {
      const { error } = await supabase
        .from("roles")
        .update({
          name: d.name.trim(),
          description: d.description?.trim() || null,
        })
        .eq("id", roleId)
        .eq("business_id", d.businessId)
        .eq("is_system", false);
      if (error) return { error: error.message };
    } else {
      const code = `${slugify(d.name)}-${Math.floor(100 + Math.random() * 900)}`;
      const { data, error } = await supabase
        .from("roles")
        .insert({
          business_id: d.businessId,
          code,
          name: d.name.trim(),
          description: d.description?.trim() || null,
          is_system: false,
        })
        .select("id")
        .single();
      if (error || !data) return { error: error?.message ?? "No se pudo crear el rol" };
      roleId = data.id;
    }

    // Write role_permissions using admin client if configured (works even before migration 0008)
    const permClient = isAdminClientConfigured()
      ? createAdminSupabaseClient()
      : supabase;

    await permClient.from("role_permissions").delete().eq("role_id", roleId);
    const { error: rpErr } = await permClient.from("role_permissions").insert(
      d.permissionIds.map((pid) => ({
        role_id: roleId!,
        permission_id: pid,
      }))
    );

    if (rpErr) return { error: rpErr.message };

    await supabase.from("audit_logs").insert({
      business_id: d.businessId,
      branch_id: ctx.branch.id,
      actor_user_id: ctx.user.id,
      action: d.id ? "custom_role_updated" : "custom_role_created",
      entity_table: "roles",
      entity_id: roleId,
      new_data_json: { name: d.name, permissions_count: d.permissionIds.length },
    });

    revalidatePath("/employees");
    return { success: true };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Error guardando rol" };
  }
}

export async function deleteCustomRoleAction(businessId: string, roleId: string) {
  try {
    await requireEmployeesManage(businessId);
    const supabase = await createServerSupabaseClient();

    const { count } = await supabase
      .from("employees")
      .select("id", { count: "exact", head: true })
      .eq("business_id", businessId)
      .eq("role_id", roleId);

    if ((count ?? 0) > 0) {
      return {
        error:
          "No puedes eliminar este rol mientras tenga trabajadores asignados. Reasígnalos primero.",
      };
    }

    const { error } = await supabase
      .from("roles")
      .delete()
      .eq("id", roleId)
      .eq("business_id", businessId)
      .eq("is_system", false);

    if (error) return { error: error.message };
    revalidatePath("/employees");
    return { success: true };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Error eliminando rol" };
  }
}

const shiftSchema = z.object({
  businessId: z.string().uuid(),
  branchId: z.string().uuid(),
  employeeId: z.string().uuid(),
  dayOfWeek: z.coerce.number().int().min(0).max(6),
  startTime: z.string().min(4),
  endTime: z.string().min(4),
});

export async function addEmployeeShiftAction(input: z.infer<typeof shiftSchema>) {
  const parsed = shiftSchema.safeParse(input);
  if (!parsed.success) return { error: "Horario inválido" };
  try {
    await requireEmployeesManage(parsed.data.businessId);
    const supabase = await createServerSupabaseClient();
    const d = parsed.data;
    const { error } = await supabase.from("employee_shifts").insert({
      business_id: d.businessId,
      branch_id: d.branchId,
      employee_id: d.employeeId,
      day_of_week: d.dayOfWeek,
      start_time: d.startTime,
      end_time: d.endTime,
    });
    if (error) return { error: error.message };
    revalidatePath("/employees");
    return { success: true };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Error guardando turno" };
  }
}

export async function deleteEmployeeShiftAction(businessId: string, shiftId: string) {
  try {
    await requireEmployeesManage(businessId);
    const supabase = await createServerSupabaseClient();
    const { error } = await supabase
      .from("employee_shifts")
      .delete()
      .eq("id", shiftId)
      .eq("business_id", businessId);
    if (error) return { error: error.message };
    revalidatePath("/employees");
    return { success: true };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Error eliminando turno" };
  }
}

export async function clockAttendanceAction(input: {
  businessId: string;
  branchId: string;
  employeeId: string;
  openAttendanceId?: string | null;
  notes?: string;
}) {
  try {
    await requireEmployeesManage(input.businessId);
    const supabase = await createServerSupabaseClient();

    if (input.openAttendanceId) {
      const { error } = await supabase
        .from("employee_attendance")
        .update({
          clock_out: new Date().toISOString(),
          notes: input.notes?.trim() || undefined,
        })
        .eq("id", input.openAttendanceId)
        .eq("business_id", input.businessId);
      if (error) return { error: error.message };
    } else {
      const { error } = await supabase.from("employee_attendance").insert({
        business_id: input.businessId,
        branch_id: input.branchId,
        employee_id: input.employeeId,
        clock_in: new Date().toISOString(),
        notes: input.notes?.trim() || null,
      });
      if (error) return { error: error.message };
    }

    revalidatePath("/employees");
    return { success: true };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Error registrando asistencia" };
  }
}

const paymentSchema = z.object({
  businessId: z.string().uuid(),
  branchId: z.string().uuid(),
  employeeId: z.string().uuid(),
  paymentType: z.enum(["salary", "commission", "bonus", "advance"]),
  amountUsd: z.coerce.number().positive("El monto debe ser mayor a cero"),
  accountId: z.string().uuid().optional().or(z.literal("")),
  notes: z.string().max(300).optional(),
});

export async function recordEmployeePaymentAction(
  input: z.infer<typeof paymentSchema>
) {
  const parsed = paymentSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.errors[0]?.message ?? "Pago inválido" };
  }

  try {
    const ctx = await requireEmployeesManage(parsed.data.businessId);
    const supabase = await createServerSupabaseClient();
    const d = parsed.data;

    const rate = ctx.exchangeRate.rate || 1;
    const amountVes = Number((d.amountUsd * rate).toFixed(4));

    const { data: emp } = await supabase
      .from("employees")
      .select("full_name")
      .eq("id", d.employeeId)
      .eq("business_id", d.businessId)
      .single();

    const { data: paymentRow, error: payErr } = await supabase
      .from("employee_payments")
      .insert({
        business_id: d.businessId,
        branch_id: d.branchId,
        employee_id: d.employeeId,
        payment_type: d.paymentType,
        amount_usd: d.amountUsd,
        amount_ves: amountVes,
        exchange_rate_used: rate,
        notes: d.notes?.trim() || null,
      })
      .select("id")
      .single();

    if (payErr) return { error: payErr.message };

    // Optional: Deduct from financial account & record payroll expense
    if (d.accountId) {
      const [accRes, catRes] = await Promise.all([
        supabase
          .from("financial_accounts")
          .select("id, currency, current_balance")
          .eq("id", d.accountId)
          .eq("business_id", d.businessId)
          .single(),
        supabase
          .from("financial_categories")
          .select("id")
          .eq("business_id", d.businessId)
          .eq("code", "payroll")
          .maybeSingle(),
      ]);

      if (accRes.data) {
        const accCurrency = accRes.data.currency as "USD" | "VES";
        const amountOriginal = accCurrency === "USD" ? d.amountUsd : amountVes;
        const typeLabels: Record<string, string> = {
          salary: "Sueldo",
          commission: "Comisión",
          bonus: "Bonificación",
          advance: "Adelanto",
        };
        const desc = `${typeLabels[d.paymentType]} — ${emp?.full_name ?? "Trabajador"}${
          d.notes?.trim() ? ` (${d.notes.trim()})` : ""
        }`;

        await supabase
          .from("financial_accounts")
          .update({
            current_balance: Number(accRes.data.current_balance) - amountOriginal,
            updated_at: new Date().toISOString(),
          })
          .eq("id", d.accountId);

        await supabase.from("financial_movements").insert({
          business_id: d.businessId,
          branch_id: d.branchId,
          account_id: d.accountId,
          category_id: catRes.data?.id ?? null,
          movement_type: "expense",
          affects_pnl: true,
          currency: accCurrency,
          amount_original: amountOriginal,
          exchange_rate_used: rate,
          amount_usd: d.amountUsd,
          amount_ves: amountVes,
          reference_type: "employee_payment",
          reference_id: paymentRow?.id ?? null,
          description: desc,
          created_by: ctx.user.id,
        });

        await supabase.from("expenses").insert({
          business_id: d.businessId,
          branch_id: d.branchId,
          category_id: catRes.data?.id ?? null,
          account_id: d.accountId,
          expense_type: d.paymentType === "commission" ? "variable" : "fixed",
          description: desc,
          currency: accCurrency,
          amount_original: amountOriginal,
          exchange_rate_used: rate,
          amount_usd: d.amountUsd,
          amount_ves: amountVes,
          payment_status: "paid",
          created_by: ctx.user.id,
        });
      }
    }

    revalidatePath("/employees");
    revalidatePath("/finance");
    revalidatePath("/finance/accounts");
    revalidatePath("/finance/movements");
    return { success: true };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Error registrando pago" };
  }
}
