import { startOfMonth } from "date-fns";
import { getAppContext } from "@/lib/auth/context";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { isAdminClientConfigured } from "@/lib/supabase/admin";
import {
  EmployeesView,
  type AttendanceRow,
  type EmployeeDetail,
  type EmployeePaymentRow,
  type PermissionItem,
  type RoleDetail,
  type ShiftRow,
} from "@/modules/employees/employees-view";

export const dynamic = "force-dynamic";

export default async function EmployeesPage() {
  const ctx = await getAppContext();
  const supabase = await createServerSupabaseClient();
  const monthStart = startOfMonth(new Date()).toISOString();

  const [empRes, rolesRes, permsRes, salesRes, shiftsRes, attRes, payRes, accRes] =
    await Promise.all([
      supabase
        .from("employees")
        .select("*")
        .eq("business_id", ctx.business.id)
        .order("created_at", { ascending: true }),
      supabase
        .from("roles")
        .select("id, business_id, code, name, description, is_system, role_permissions(permission_id, permissions(code))")
        .or(`business_id.is.null,business_id.eq.${ctx.business.id}`)
        .order("is_system", { ascending: false })
        .order("name", { ascending: true }),
      supabase
        .from("permissions")
        .select("id, code, module, description")
        .order("module", { ascending: true })
        .order("code", { ascending: true }),
      supabase
        .from("sales")
        .select("seller_employee_id, total_usd")
        .eq("business_id", ctx.business.id)
        .eq("status", "completed")
        .gte("created_at", monthStart),
      supabase
        .from("employee_shifts")
        .select("id, employee_id, branch_id, day_of_week, start_time, end_time")
        .eq("business_id", ctx.business.id)
        .order("day_of_week", { ascending: true })
        .order("start_time", { ascending: true }),
      supabase
        .from("employee_attendance")
        .select("id, employee_id, clock_in, clock_out, notes")
        .eq("business_id", ctx.business.id)
        .order("clock_in", { ascending: false })
        .limit(40),
      supabase
        .from("employee_payments")
        .select("id, employee_id, payment_type, amount_usd, amount_ves, paid_at, notes")
        .eq("business_id", ctx.business.id)
        .order("paid_at", { ascending: false })
        .limit(40),
      supabase
        .from("financial_accounts")
        .select("id, name, currency")
        .eq("business_id", ctx.business.id)
        .eq("is_active", true)
        .order("name", { ascending: true }),
    ]);

  const salesByEmp = new Map<string, { total: number; count: number }>();
  for (const s of salesRes.data ?? []) {
    if (!s.seller_employee_id) continue;
    const cur = salesByEmp.get(s.seller_employee_id) ?? { total: 0, count: 0 };
    cur.total += Number(s.total_usd ?? 0);
    cur.count += 1;
    salesByEmp.set(s.seller_employee_id, cur);
  }

  const attendanceRows = (attRes.data ?? []) as AttendanceRow[];
  const openAttByEmp = new Map<string, AttendanceRow>();
  for (const a of attendanceRows) {
    if (!a.clock_out && !openAttByEmp.has(a.employee_id)) {
      openAttByEmp.set(a.employee_id, a);
    }
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const roles: RoleDetail[] = (rolesRes.data ?? []).map((r: any) => ({
    id: r.id,
    business_id: r.business_id,
    code: r.code,
    name: r.name,
    description: r.description,
    is_system: Boolean(r.is_system),
    permissionIds: (r.role_permissions ?? [])
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      .map((rp: any) => rp.permission_id)
      .filter(Boolean),
    permissionCodes: (r.role_permissions ?? [])
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      .map((rp: any) => rp.permissions?.code)
      .filter(Boolean),
  }));

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const employees: EmployeeDetail[] = (empRes.data ?? []).map((e: any) => {
    const perf = salesByEmp.get(e.id) ?? { total: 0, count: 0 };
    const commRate = Number(e.commission_rate_pct ?? 0);
    const openAtt = openAttByEmp.get(e.id);
    return {
      id: e.id,
      branch_id: e.branch_id,
      user_id: e.user_id,
      role_id: e.role_id,
      full_name: e.full_name,
      document_id: e.document_id,
      position: e.position,
      phone: e.phone,
      email: e.email,
      hire_date: e.hire_date,
      base_salary_usd: Number(e.base_salary_usd ?? 0),
      commission_rate_pct: commRate,
      custom_permissions_json: Array.isArray(e.custom_permissions_json)
        ? e.custom_permissions_json
        : [],
      status: e.status,
      monthSalesUsd: perf.total,
      monthOrdersCount: perf.count,
      estimatedCommissionUsd: Number(((perf.total * commRate) / 100).toFixed(2)),
      openAttendanceId: openAtt?.id ?? null,
      openClockIn: openAtt?.clock_in ?? null,
    };
  });

  const canManage =
    ctx.roleCode === "superadmin" ||
    ctx.roleCode === "admin" ||
    ctx.permissions.includes("employees.manage");

  return (
    <EmployeesView
      businessId={ctx.business.id}
      activeBranchId={ctx.branch.id}
      exchangeRate={ctx.exchangeRate.rate}
      canManage={canManage}
      adminLoginSupported={isAdminClientConfigured()}
      branches={ctx.branches.map((b) => ({ id: b.id, name: b.name }))}
      accounts={
        (accRes.data ?? []) as { id: string; name: string; currency: "USD" | "VES" }[]
      }
      roles={roles}
      permissions={(permsRes.data ?? []) as PermissionItem[]}
      employees={employees}
      shifts={(shiftsRes.data ?? []) as ShiftRow[]}
      attendance={attendanceRows}
      payments={(payRes.data ?? []) as EmployeePaymentRow[]}
    />
  );
}
