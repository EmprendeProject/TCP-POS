"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { format, differenceInMinutes } from "date-fns";
import { es } from "date-fns/locale";
import {
  UserPlus,
  ShieldPlus,
  Search,
  Edit3,
  Clock,
  DollarSign,
  KeyRound,
  Shield,
  Trash2,
  Calendar,
  LogIn,
  LogOut,
  Users,
  TrendingUp,
  CheckCircle2,
  Wallet,
} from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Label, SelectNative } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { formatUSD, formatVES, usdToVes } from "@/lib/currency";
import {
  addEmployeeShiftAction,
  clockAttendanceAction,
  deleteCustomRoleAction,
  deleteEmployeeShiftAction,
  recordEmployeePaymentAction,
  saveCustomRoleAction,
  saveEmployeeAction,
  toggleEmployeeStatusAction,
} from "./actions";

export interface PermissionItem {
  id: string;
  code: string;
  module: string;
  description: string;
}

export interface RoleDetail {
  id: string;
  business_id: string | null;
  code: string;
  name: string;
  description: string | null;
  is_system: boolean;
  permissionIds: string[];
  permissionCodes: string[];
}

export interface EmployeeDetail {
  id: string;
  branch_id: string | null;
  user_id: string | null;
  role_id: string;
  full_name: string;
  document_id: string | null;
  position: string;
  phone: string | null;
  email: string | null;
  hire_date: string | null;
  base_salary_usd: number;
  commission_rate_pct: number;
  custom_permissions_json: string[];
  status: "active" | "inactive" | "suspended";
  monthSalesUsd: number;
  monthOrdersCount: number;
  estimatedCommissionUsd: number;
  openAttendanceId: string | null;
  openClockIn: string | null;
}

export interface ShiftRow {
  id: string;
  employee_id: string;
  branch_id: string;
  day_of_week: number;
  start_time: string;
  end_time: string;
}

export interface AttendanceRow {
  id: string;
  employee_id: string;
  clock_in: string;
  clock_out: string | null;
  notes: string | null;
}

export interface EmployeePaymentRow {
  id: string;
  employee_id: string;
  payment_type: "salary" | "commission" | "bonus" | "advance";
  amount_usd: number;
  amount_ves: number;
  paid_at: string;
  notes: string | null;
}

const WEEKDAYS = [
  "Domingo",
  "Lunes",
  "Martes",
  "Miércoles",
  "Jueves",
  "Viernes",
  "Sábado",
];

const PAYMENT_TYPE_LABELS: Record<string, string> = {
  salary: "Sueldo",
  commission: "Comisión",
  bonus: "Bonificación",
  advance: "Adelanto",
};

const MODULE_LABELS: Record<string, string> = {
  dashboard: "Inicio",
  pos: "Punto de Venta",
  orders: "Pedidos",
  kitchen: "Despacho",
  products: "Productos",
  recipes: "Kits y Costos",
  inventory: "Inventario",
  purchases: "Compras",
  cash: "Caja y Bancos",
  finance: "Finanzas",
  currency: "Multimoneda",
  customers: "Clientes",
  employees: "Trabajadores",
  branches: "Sucursales",
  reports: "Reportes",
  ai: "TCP AI",
  settings: "Configuración",
};

function displayRoleName(role: RoleDetail): string {
  if (role.is_system && role.code === "kitchen") return "Despacho / Preparación";
  return role.name;
}

function displayPermDesc(perm: PermissionItem): string {
  if (perm.code === "kitchen.kds") return "Operar tablero de despacho y entrega de pedidos";
  return perm.description;
}

export function EmployeesView({
  businessId,
  activeBranchId,
  exchangeRate,
  canManage,
  adminLoginSupported,
  branches,
  accounts,
  roles,
  permissions,
  employees,
  shifts,
  attendance,
  payments,
}: {
  businessId: string;
  activeBranchId: string;
  exchangeRate: number;
  canManage: boolean;
  adminLoginSupported: boolean;
  branches: { id: string; name: string }[];
  accounts: { id: string; name: string; currency: "USD" | "VES" }[];
  roles: RoleDetail[];
  permissions: PermissionItem[];
  employees: EmployeeDetail[];
  shifts: ShiftRow[];
  attendance: AttendanceRow[];
  payments: EmployeePaymentRow[];
}) {
  const router = useRouter();
  const [tab, setTab] = useState<"team" | "roles" | "attendance" | "payroll">("team");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "inactive" | "suspended">("all");
  const [isPending, startTransition] = useTransition();

  // Employee modal state
  const [empModalOpen, setEmpModalOpen] = useState(false);
  const [editingEmp, setEditingEmp] = useState<EmployeeDetail | null>(null);
  const [fullName, setFullName] = useState("");
  const [documentId, setDocumentId] = useState("");
  const [position, setPosition] = useState("Vendedor");
  const [branchId, setBranchId] = useState(activeBranchId);
  const [roleId, setRoleId] = useState(
    roles.find((r) => r.code === "seller")?.id ??
      roles.find((r) => r.code === "cashier")?.id ??
      roles[0]?.id ??
      ""
  );
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [hireDate, setHireDate] = useState(new Date().toISOString().slice(0, 10));
  const [baseSalaryUsd, setBaseSalaryUsd] = useState("0");
  const [commissionRatePct, setCommissionRatePct] = useState("0");
  const [empStatus, setEmpStatus] = useState<"active" | "inactive" | "suspended">("active");
  const [customPerms, setCustomPerms] = useState<string[]>([]);
  const [createLoginAccess, setCreateLoginAccess] = useState(false);
  const [tempPassword, setTempPassword] = useState("");
  const [showExtraPerms, setShowExtraPerms] = useState(false);

  // Custom role modal state
  const [roleModalOpen, setRoleModalOpen] = useState(false);
  const [editingRole, setEditingRole] = useState<RoleDetail | null>(null);
  const [roleName, setRoleName] = useState("");
  const [roleDesc, setRoleDesc] = useState("");
  const [selectedPermIds, setSelectedPermIds] = useState<string[]>([]);

  // Shift modal state
  const [shiftModalOpen, setShiftModalOpen] = useState(false);
  const [shiftEmpId, setShiftEmpId] = useState(employees[0]?.id ?? "");
  const [shiftDay, setShiftDay] = useState("1");
  const [shiftStart, setShiftStart] = useState("08:00");
  const [shiftEnd, setShiftEnd] = useState("17:00");

  // Payroll payment modal state
  const [payModalOpen, setPayModalOpen] = useState(false);
  const [payEmpId, setPayEmpId] = useState(employees[0]?.id ?? "");
  const [payType, setPayType] = useState<"salary" | "commission" | "bonus" | "advance">("salary");
  const [payAmountUsd, setPayAmountUsd] = useState("");
  const [payAccountId, setPayAccountId] = useState(accounts[0]?.id ?? "");
  const [payNotes, setPayNotes] = useState("");

  const roleMap = useMemo(() => new Map(roles.map((r) => [r.id, r])), [roles]);
  const branchMap = useMemo(() => new Map(branches.map((b) => [b.id, b.name])), [branches]);
  const empMap = useMemo(() => new Map(employees.map((e) => [e.id, e])), [employees]);

  const permsByModule = useMemo(() => {
    const groups = new Map<string, PermissionItem[]>();
    for (const p of permissions) {
      const list = groups.get(p.module) ?? [];
      list.push(p);
      groups.set(p.module, list);
    }
    return Array.from(groups.entries());
  }, [permissions]);

  const filteredEmployees = useMemo(() => {
    return employees.filter((e) => {
      if (statusFilter !== "all" && e.status !== statusFilter) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        const rName = roleMap.get(e.role_id)?.name ?? "";
        return (
          e.full_name.toLowerCase().includes(q) ||
          e.position.toLowerCase().includes(q) ||
          (e.document_id ?? "").toLowerCase().includes(q) ||
          (e.email ?? "").toLowerCase().includes(q) ||
          rName.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [employees, statusFilter, search, roleMap]);

  const kpis = useMemo(() => {
    const activeCount = employees.filter((e) => e.status === "active").length;
    const withLoginCount = employees.filter((e) => Boolean(e.user_id)).length;
    const clockedInCount = employees.filter((e) => Boolean(e.openAttendanceId)).length;
    const totalSalesMonth = employees.reduce((s, e) => s + e.monthSalesUsd, 0);
    const totalCommissions = employees.reduce((s, e) => s + e.estimatedCommissionUsd, 0);
    const totalPaidMonth = payments.reduce((s, p) => s + Number(p.amount_usd), 0);
    return {
      activeCount,
      withLoginCount,
      clockedInCount,
      totalSalesMonth,
      totalCommissions,
      totalPaidMonth,
    };
  }, [employees, payments]);

  function openNewEmployee() {
    setEditingEmp(null);
    setFullName("");
    setDocumentId("");
    setPosition("Asesor de Ventas");
    setBranchId(activeBranchId);
    setRoleId(
      roles.find((r) => r.code === "seller")?.id ??
        roles.find((r) => r.code === "cashier")?.id ??
        roles[0]?.id ??
        ""
    );
    setPhone("");
    setEmail("");
    setHireDate(new Date().toISOString().slice(0, 10));
    setBaseSalaryUsd("0");
    setCommissionRatePct("0");
    setEmpStatus("active");
    setCustomPerms([]);
    setCreateLoginAccess(false);
    setTempPassword("");
    setShowExtraPerms(false);
    setEmpModalOpen(true);
  }

  function openEditEmployee(emp: EmployeeDetail) {
    setEditingEmp(emp);
    setFullName(emp.full_name);
    setDocumentId(emp.document_id ?? "");
    setPosition(emp.position);
    setBranchId(emp.branch_id ?? activeBranchId);
    setRoleId(emp.role_id);
    setPhone(emp.phone ?? "");
    setEmail(emp.email ?? "");
    setHireDate(emp.hire_date ?? new Date().toISOString().slice(0, 10));
    setBaseSalaryUsd(String(emp.base_salary_usd ?? 0));
    setCommissionRatePct(String(emp.commission_rate_pct ?? 0));
    setEmpStatus(emp.status);
    setCustomPerms(Array.isArray(emp.custom_permissions_json) ? emp.custom_permissions_json : []);
    setCreateLoginAccess(false);
    setTempPassword("");
    setShowExtraPerms((emp.custom_permissions_json?.length ?? 0) > 0);
    setEmpModalOpen(true);
  }

  function handleSaveEmployee(e: React.FormEvent) {
    e.preventDefault();
    startTransition(async () => {
      const res = await saveEmployeeAction({
        id: editingEmp?.id,
        businessId,
        branchId,
        roleId,
        fullName,
        documentId,
        position,
        phone,
        email,
        hireDate,
        baseSalaryUsd: Number(baseSalaryUsd || 0),
        commissionRatePct: Number(commissionRatePct || 0),
        status: empStatus,
        customPermissions: customPerms,
        createLoginAccess,
        tempPassword: createLoginAccess ? tempPassword : undefined,
      });

      if (res.error) {
        toast.error(res.error);
      } else {
        toast.success(
          res.loginCreated
            ? "Trabajador guardado y acceso de inicio de sesión creado"
            : editingEmp
            ? "Trabajador actualizado"
            : "Trabajador registrado"
        );
        setEmpModalOpen(false);
        router.refresh();
      }
    });
  }

  function handleQuickStatus(emp: EmployeeDetail) {
    const nextStatus = emp.status === "active" ? "inactive" : "active";
    startTransition(async () => {
      const res = await toggleEmployeeStatusAction({
        businessId,
        employeeId: emp.id,
        status: nextStatus,
      });
      if (res.error) toast.error(res.error);
      else {
        toast.success(
          nextStatus === "active" ? `${emp.full_name} reactivado` : `${emp.full_name} marcado inactivo`
        );
        router.refresh();
      }
    });
  }

  function openNewRole() {
    setEditingRole(null);
    setRoleName("");
    setRoleDesc("");
    const defaults = permissions
      .filter((p) => ["dashboard.view", "pos.sell", "customers.manage"].includes(p.code))
      .map((p) => p.id);
    setSelectedPermIds(defaults);
    setRoleModalOpen(true);
  }

  function openEditRole(role: RoleDetail) {
    setEditingRole(role);
    setRoleName(role.name);
    setRoleDesc(role.description ?? "");
    setSelectedPermIds(role.permissionIds);
    setRoleModalOpen(true);
  }

  function handleSaveRole(e: React.FormEvent) {
    e.preventDefault();
    startTransition(async () => {
      const res = await saveCustomRoleAction({
        id: editingRole?.id,
        businessId,
        name: roleName,
        description: roleDesc,
        permissionIds: selectedPermIds,
      });
      if (res.error) toast.error(res.error);
      else {
        toast.success(editingRole ? "Rol actualizado" : "Rol personalizado creado");
        setRoleModalOpen(false);
        router.refresh();
      }
    });
  }

  function handleDeleteRole(role: RoleDetail) {
    startTransition(async () => {
      const res = await deleteCustomRoleAction(businessId, role.id);
      if (res.error) toast.error(res.error);
      else {
        toast.success(`Rol "${role.name}" eliminado`);
        router.refresh();
      }
    });
  }

  function handleClock(emp: EmployeeDetail) {
    startTransition(async () => {
      const res = await clockAttendanceAction({
        businessId,
        branchId: emp.branch_id ?? activeBranchId,
        employeeId: emp.id,
        openAttendanceId: emp.openAttendanceId,
      });
      if (res.error) toast.error(res.error);
      else {
        toast.success(
          emp.openAttendanceId
            ? `Salida registrada para ${emp.full_name}`
            : `Entrada registrada para ${emp.full_name}`
        );
        router.refresh();
      }
    });
  }

  function handleAddShift(e: React.FormEvent) {
    e.preventDefault();
    startTransition(async () => {
      const emp = empMap.get(shiftEmpId);
      const res = await addEmployeeShiftAction({
        businessId,
        branchId: emp?.branch_id ?? activeBranchId,
        employeeId: shiftEmpId,
        dayOfWeek: Number(shiftDay),
        startTime: shiftStart,
        endTime: shiftEnd,
      });
      if (res.error) toast.error(res.error);
      else {
        toast.success("Turno asignado");
        setShiftModalOpen(false);
        router.refresh();
      }
    });
  }

  function openPayModal(emp?: EmployeeDetail) {
    const target = emp ?? employees[0];
    if (target) {
      setPayEmpId(target.id);
      setPayAmountUsd(
        target.base_salary_usd > 0 ? String(target.base_salary_usd) : ""
      );
    }
    setPayType("salary");
    setPayNotes("");
    setPayModalOpen(true);
  }

  function handleRecordPayment(e: React.FormEvent) {
    e.preventDefault();
    startTransition(async () => {
      const emp = empMap.get(payEmpId);
      const res = await recordEmployeePaymentAction({
        businessId,
        branchId: emp?.branch_id ?? activeBranchId,
        employeeId: payEmpId,
        paymentType: payType,
        amountUsd: Number(payAmountUsd),
        accountId: payAccountId || "",
        notes: payNotes,
      });
      if (res.error) toast.error(res.error);
      else {
        toast.success("Pago registrado en nómina y finanzas");
        setPayModalOpen(false);
        router.refresh();
      }
    });
  }

  return (
    <div className="max-w-5xl mx-auto space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Trabajadores y Roles</h1>
          <p className="text-xs sm:text-sm text-[var(--muted-foreground)]">
            Administra tu equipo de tienda, accesos por rol, horarios, asistencia y comisiones de ventas.
          </p>
        </div>

        {canManage && (
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="soft" size="sm" onClick={openNewRole}>
              <ShieldPlus className="h-4 w-4" />
              Nuevo rol
            </Button>
            <Button size="sm" onClick={openNewEmployee}>
              <UserPlus className="h-4 w-4" />
              Añadir trabajador
            </Button>
          </div>
        )}
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Card>
          <CardContent className="p-4 space-y-1">
            <p className="text-[11px] font-medium text-[var(--muted-foreground)] flex items-center gap-1.5">
              <Users className="h-3.5 w-3.5 text-[var(--brand)]" />
              Equipo activo
            </p>
            <p className="text-xl font-bold tabular-nums">
              {kpis.activeCount}{" "}
              <span className="text-xs font-normal text-[var(--muted-foreground)]">
                / {employees.length}
              </span>
            </p>
            <p className="text-[11px] text-[var(--muted-foreground)]">
              {kpis.withLoginCount} con acceso al sistema
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4 space-y-1">
            <p className="text-[11px] font-medium text-[var(--muted-foreground)] flex items-center gap-1.5">
              <Clock className="h-3.5 w-3.5 text-emerald-600" />
              En turno hoy
            </p>
            <p className="text-xl font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
              {kpis.clockedInCount}
            </p>
            <p className="text-[11px] text-[var(--muted-foreground)]">Asistencia abierta</p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4 space-y-1">
            <p className="text-[11px] font-medium text-[var(--muted-foreground)] flex items-center gap-1.5">
              <TrendingUp className="h-3.5 w-3.5 text-[var(--brand)]" />
              Ventas equipo (mes)
            </p>
            <p className="text-xl font-bold tabular-nums">
              {formatUSD(kpis.totalSalesMonth)}
            </p>
            <p className="text-[11px] text-[var(--brand)] font-semibold tabular-nums">
              Comisiones est.: {formatUSD(kpis.totalCommissions)}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4 space-y-1">
            <p className="text-[11px] font-medium text-[var(--muted-foreground)] flex items-center gap-1.5">
              <Wallet className="h-3.5 w-3.5 text-sky-600" />
              Pagos registrados
            </p>
            <p className="text-xl font-bold tabular-nums">
              {formatUSD(kpis.totalPaidMonth)}
            </p>
            <p className="text-[11px] text-[var(--muted-foreground)] tabular-nums">
              {formatVES(usdToVes(kpis.totalPaidMonth, exchangeRate))}
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Mobile-Friendly Pill Tabs */}
      <div className="flex gap-2 overflow-x-auto pb-1 no-scrollbar">
        {[
          { id: "team", label: `Equipo (${employees.length})` },
          { id: "roles", label: `Roles y Permisos (${roles.length})` },
          { id: "attendance", label: "Asistencia y Turnos" },
          { id: "payroll", label: "Pagos y Comisiones" },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id as typeof tab)}
            className={`shrink-0 rounded-full px-4 py-2 text-xs font-semibold transition-all cursor-pointer ${
              tab === t.id
                ? "bg-[var(--brand)] text-white shadow-sm"
                : "bg-[var(--card)] border border-[var(--border)] text-[var(--muted-foreground)]"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* TAB 1: TEAM DIRECTORY */}
      {tab === "team" && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row gap-2.5">
            <div className="relative flex-1">
              <Search className="h-4 w-4 text-[var(--muted-foreground)] absolute left-4 top-3.5" />
              <Input
                placeholder="Buscar por nombre, cargo, cédula o rol..."
                className="pl-11 rounded-full shadow-soft"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <div className="flex gap-1.5 overflow-x-auto no-scrollbar">
              {(["all", "active", "inactive", "suspended"] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`shrink-0 rounded-full px-3.5 py-2 text-xs font-semibold cursor-pointer ${
                    statusFilter === st
                      ? "bg-[var(--brand-tint)] text-[var(--brand-ink)]"
                      : "bg-[var(--card)] border border-[var(--border)] text-[var(--muted-foreground)]"
                  }`}
                >
                  {st === "all"
                    ? "Todos"
                    : st === "active"
                    ? "Activos"
                    : st === "inactive"
                    ? "Inactivos"
                    : "Suspendidos"}
                </button>
              ))}
            </div>
          </div>

          {filteredEmployees.length === 0 ? (
            <EmptyState
              icon={Users}
              title="No se encontraron trabajadores"
              description="Añade a tus vendedores, cajeros, almacenistas o encargados de tienda con su rol y permisos."
              action={
                canManage ? (
                  <Button onClick={openNewEmployee}>
                    <UserPlus className="h-4 w-4" />
                    Añadir primer trabajador
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <Card className="rounded-3xl overflow-hidden divide-y divide-[var(--border)]">
              {filteredEmployees.map((emp) => {
                const role = roleMap.get(emp.role_id);
                const brName = emp.branch_id ? branchMap.get(emp.branch_id) : null;
                const initials = emp.full_name
                  .split(" ")
                  .map((w) => w[0])
                  .slice(0, 2)
                  .join("")
                  .toUpperCase();

                return (
                  <div
                    key={emp.id}
                    className="p-4 sm:px-5 hover:bg-[var(--brand-soft)]/35 transition-colors space-y-3"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="relative h-12 w-12 rounded-full bg-[var(--brand-tint)] text-[var(--brand-ink)] flex items-center justify-center font-bold text-sm shrink-0">
                          {initials}
                          {emp.openAttendanceId && (
                            <span
                              title="En turno ahora"
                              className="absolute bottom-0 right-0 h-3.5 w-3.5 rounded-full bg-emerald-500 ring-2 ring-[var(--card)]"
                            />
                          )}
                        </div>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <p className="font-bold text-sm sm:text-base truncate">
                              {emp.full_name}
                            </p>
                            <Badge variant="brand">
                              {role ? displayRoleName(role) : "Operador"}
                            </Badge>
                            {emp.user_id ? (
                              <Badge variant="success">
                                <KeyRound className="h-2.5 w-2.5" /> Con acceso
                              </Badge>
                            ) : (
                              <Badge variant="secondary">Sin login</Badge>
                            )}
                          </div>
                          <p className="text-xs text-[var(--muted-foreground)] mt-0.5 truncate">
                            {emp.position}
                            {brName ? ` · ${brName}` : ""}
                            {emp.document_id ? ` · CI: ${emp.document_id}` : ""}
                            {emp.phone ? ` · ${emp.phone}` : ""}
                          </p>
                        </div>
                      </div>

                      <Badge
                        variant={
                          emp.status === "active"
                            ? "success"
                            : emp.status === "suspended"
                            ? "destructive"
                            : "secondary"
                        }
                      >
                        {emp.status === "active"
                          ? "Activo"
                          : emp.status === "suspended"
                          ? "Suspendido"
                          : "Inactivo"}
                      </Badge>
                    </div>

                    {/* 3-Metric Row + Action Pills */}
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
                      <div className="grid grid-cols-3 gap-3 text-xs tabular-nums flex-1 max-w-md">
                        <div>
                          <p className="text-[10px] text-[var(--muted-foreground)]">
                            Ventas mes ({emp.monthOrdersCount})
                          </p>
                          <p className="font-bold">{formatUSD(emp.monthSalesUsd)}</p>
                        </div>
                        <div>
                          <p className="text-[10px] text-[var(--muted-foreground)]">
                            Comisión ({emp.commission_rate_pct}%)
                          </p>
                          <p className="font-bold text-[var(--brand)]">
                            {formatUSD(emp.estimatedCommissionUsd)}
                          </p>
                        </div>
                        <div>
                          <p className="text-[10px] text-[var(--muted-foreground)]">
                            Sueldo base
                          </p>
                          <p className="font-bold">{formatUSD(emp.base_salary_usd)}</p>
                        </div>
                      </div>

                      {canManage && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Button
                            size="sm"
                            variant={emp.openAttendanceId ? "destructive" : "soft"}
                            disabled={isPending}
                            onClick={() => handleClock(emp)}
                          >
                            {emp.openAttendanceId ? (
                              <>
                                <LogOut className="h-3.5 w-3.5" /> Salida
                              </>
                            ) : (
                              <>
                                <LogIn className="h-3.5 w-3.5" /> Entrada
                              </>
                            )}
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => openPayModal(emp)}
                          >
                            <DollarSign className="h-3.5 w-3.5" /> Pagar
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => openEditEmployee(emp)}
                          >
                            <Edit3 className="h-3.5 w-3.5" /> Editar
                          </Button>
                          <button
                            type="button"
                            onClick={() => handleQuickStatus(emp)}
                            disabled={isPending}
                            className="text-[11px] font-semibold text-[var(--muted-foreground)] hover:text-[var(--foreground)] px-2 cursor-pointer"
                          >
                            {emp.status === "active" ? "Desactivar" : "Reactivar"}
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </Card>
          )}
        </div>
      )}

      {/* TAB 2: ROLES & GRANULAR PERMISSIONS */}
      {tab === "roles" && (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs text-[var(--muted-foreground)]">
              Cada rol controla qué módulos y acciones puede ejecutar el trabajador dentro de TCP POS.
            </p>
            {canManage && (
              <Button size="sm" onClick={openNewRole}>
                <ShieldPlus className="h-4 w-4" />
                Crear rol personalizado
              </Button>
            )}
          </div>

          <div className="grid md:grid-cols-2 gap-4">
            {roles.map((r) => {
              const membersCount = employees.filter((e) => e.role_id === r.id).length;
              return (
                <Card key={r.id} className="p-5 flex flex-col justify-between gap-4">
                  <div className="space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        <span className="h-10 w-10 rounded-full bg-[var(--brand-soft)] text-[var(--brand)] flex items-center justify-center shrink-0">
                          <Shield className="h-4 w-4" />
                        </span>
                        <div>
                          <div className="flex items-center gap-2">
                            <h3 className="font-bold text-sm">{displayRoleName(r)}</h3>
                            <Badge variant={r.is_system ? "secondary" : "brand"}>
                              {r.is_system ? "Base" : "Personalizado"}
                            </Badge>
                          </div>
                          <p className="text-[11px] text-[var(--muted-foreground)]">
                            {membersCount} trabajador(es) · {r.permissionCodes.length} permisos
                          </p>
                        </div>
                      </div>

                      {canManage && !r.is_system && (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openEditRole(r)}
                            className="h-8 w-8 rounded-full bg-[var(--brand-soft)] text-[var(--brand-ink)] flex items-center justify-center cursor-pointer"
                            title="Editar rol"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteRole(r)}
                            disabled={isPending}
                            className="h-8 w-8 rounded-full bg-red-500/10 text-red-600 flex items-center justify-center cursor-pointer"
                            title="Eliminar rol"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      )}
                    </div>

                    {r.description && (
                      <p className="text-xs text-[var(--muted-foreground)] leading-relaxed">
                        {r.description}
                      </p>
                    )}

                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {r.permissionCodes.slice(0, 8).map((code) => (
                        <span
                          key={code}
                          className="rounded-full bg-[var(--muted)] px-2.5 py-0.5 text-[10px] font-semibold text-[var(--muted-foreground)]"
                        >
                          {code}
                        </span>
                      ))}
                      {r.permissionCodes.length > 8 && (
                        <span className="rounded-full bg-[var(--brand-soft)] px-2.5 py-0.5 text-[10px] font-bold text-[var(--brand-ink)]">
                          +{r.permissionCodes.length - 8} más
                        </span>
                      )}
                    </div>
                  </div>
                </Card>
              );
            })}
          </div>
        </div>
      )}

      {/* TAB 3: ATTENDANCE & SHIFTS */}
      {tab === "attendance" && (
        <div className="grid lg:grid-cols-2 gap-5">
          {/* Weekly Shifts */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold flex items-center gap-2">
                <Calendar className="h-4 w-4 text-[var(--brand)]" />
                Horarios y Turnos Semanales
              </h2>
              {canManage && employees.length > 0 && (
                <Button size="sm" variant="soft" onClick={() => setShiftModalOpen(true)}>
                  + Asignar turno
                </Button>
              )}
            </div>

            {shifts.length === 0 ? (
              <EmptyState
                icon={Calendar}
                title="Sin horarios configurados"
                description="Asigna los días y horas laborales de cada trabajador."
              />
            ) : (
              <Card className="rounded-3xl overflow-hidden divide-y divide-[var(--border)]">
                {shifts.map((sh) => {
                  const emp = empMap.get(sh.employee_id);
                  return (
                    <div
                      key={sh.id}
                      className="px-4 py-3 flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-bold text-sm truncate">
                          {emp?.full_name ?? "Trabajador"}
                        </p>
                        <p className="text-[var(--muted-foreground)] tabular-nums">
                          {WEEKDAYS[sh.day_of_week]} · {sh.start_time.slice(0, 5)} –{" "}
                          {sh.end_time.slice(0, 5)}
                        </p>
                      </div>
                      {canManage && (
                        <button
                          type="button"
                          onClick={() =>
                            startTransition(async () => {
                              await deleteEmployeeShiftAction(businessId, sh.id);
                              router.refresh();
                            })
                          }
                          className="p-2 text-red-500 hover:bg-red-500/10 rounded-full cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </Card>
            )}
          </div>

          {/* Recent Attendance Logs */}
          <div className="space-y-3">
            <h2 className="text-sm font-bold flex items-center gap-2">
              <Clock className="h-4 w-4 text-emerald-600" />
              Registro de Asistencia Reciente
            </h2>
            {attendance.length === 0 ? (
              <EmptyState
                icon={Clock}
                title="Sin registros de asistencia aún"
                description="Usa el botón Entrada / Salida en la pestaña Equipo para llevar el control diario."
              />
            ) : (
              <Card className="rounded-3xl overflow-hidden divide-y divide-[var(--border)]">
                {attendance.map((att) => {
                  const emp = empMap.get(att.employee_id);
                  const mins = att.clock_out
                    ? differenceInMinutes(new Date(att.clock_out), new Date(att.clock_in))
                    : null;
                  return (
                    <div
                      key={att.id}
                      className="px-4 py-3 flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-bold text-sm truncate">
                          {emp?.full_name ?? "Trabajador"}
                        </p>
                        <p className="text-[var(--muted-foreground)] tabular-nums">
                          Entrada: {format(new Date(att.clock_in), "dd MMM · HH:mm", { locale: es })}
                          {att.clock_out
                            ? ` → Salida: ${format(new Date(att.clock_out), "HH:mm")}`
                            : " · En curso"}
                        </p>
                      </div>
                      <Badge variant={att.clock_out ? "secondary" : "success"}>
                        {mins !== null
                          ? `${Math.floor(mins / 60)}h ${mins % 60}m`
                          : "Activo"}
                      </Badge>
                    </div>
                  );
                })}
              </Card>
            )}
          </div>
        </div>
      )}

      {/* TAB 4: PAYROLL, COMMISSIONS & BONUSES */}
      {tab === "payroll" && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <p className="text-xs text-[var(--muted-foreground)]">
              Registra sueldos, comisiones, bonificaciones y adelantos con descuento opcional en Caja y Bancos.
            </p>
            {canManage && employees.length > 0 && (
              <Button size="sm" onClick={() => openPayModal()}>
                <DollarSign className="h-4 w-4" />
                Registrar pago
              </Button>
            )}
          </div>

          {payments.length === 0 ? (
            <EmptyState
              icon={Wallet}
              title="Sin pagos de nómina registrados"
              description="Registra sueldos, comisiones o bonos para integrarlos automáticamente en tu Estado de Resultados."
              action={
                canManage && employees.length > 0 ? (
                  <Button onClick={() => openPayModal()}>Registrar primer pago</Button>
                ) : undefined
              }
            />
          ) : (
            <Card className="rounded-3xl overflow-hidden divide-y divide-[var(--border)]">
              {payments.map((p) => {
                const emp = empMap.get(p.employee_id);
                return (
                  <div
                    key={p.id}
                    className="px-4 sm:px-5 py-3.5 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center gap-2">
                        <Badge variant="brand">
                          {PAYMENT_TYPE_LABELS[p.payment_type] ?? p.payment_type}
                        </Badge>
                        <span className="text-[11px] text-[var(--muted-foreground)] tabular-nums">
                          {format(new Date(p.paid_at), "dd MMM yyyy · HH:mm", { locale: es })}
                        </span>
                      </div>
                      <p className="font-bold text-sm truncate">
                        {emp?.full_name ?? "Trabajador"}
                      </p>
                      {p.notes && (
                        <p className="text-xs text-[var(--muted-foreground)] truncate">
                          {p.notes}
                        </p>
                      )}
                    </div>
                    <div className="text-right tabular-nums shrink-0">
                      <p className="font-bold text-sm">{formatUSD(p.amount_usd)}</p>
                      <p className="text-[11px] text-[var(--muted-foreground)]">
                        {formatVES(p.amount_ves)}
                      </p>
                    </div>
                  </div>
                );
              })}
            </Card>
          )}
        </div>
      )}

      {/* MODAL 1: ADD / EDIT WORKER */}
      <Dialog open={empModalOpen} onOpenChange={setEmpModalOpen}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>
              {editingEmp ? `Editar: ${editingEmp.full_name}` : "Añadir Trabajador"}
            </DialogTitle>
            <DialogDescription>
              Asigna rol, sucursal, sueldo/comisión y opcionalmente crea su acceso de inicio de sesión.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSaveEmployee} className="space-y-4">
            <div className="grid sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>Nombre completo *</Label>
                <Input
                  required
                  placeholder="Ej. María Rodríguez"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Cédula / Documento</Label>
                <Input
                  placeholder="V-20.123.456"
                  value={documentId}
                  onChange={(e) => setDocumentId(e.target.value)}
                />
              </div>
            </div>

            <div className="grid sm:grid-cols-3 gap-3">
              <div className="space-y-1.5">
                <Label>Cargo en tienda *</Label>
                <Input
                  required
                  placeholder="Asesor de Ventas, Cajero..."
                  value={position}
                  onChange={(e) => setPosition(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Rol de permisos *</Label>
                <SelectNative value={roleId} onChange={(e) => setRoleId(e.target.value)}>
                  {roles.map((r) => (
                    <option key={r.id} value={r.id}>
                      {displayRoleName(r)}
                    </option>
                  ))}
                </SelectNative>
              </div>
              <div className="space-y-1.5">
                <Label>Sucursal asignada</Label>
                <SelectNative value={branchId} onChange={(e) => setBranchId(e.target.value)}>
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </SelectNative>
              </div>
            </div>

            <div className="grid sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>Teléfono / WhatsApp</Label>
                <Input
                  placeholder="+58 412 000 0000"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Correo electrónico</Label>
                <Input
                  type="email"
                  placeholder="trabajador@tutienda.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div className="space-y-1.5">
                <Label>Sueldo base ($)</Label>
                <Input
                  type="number"
                  step="1"
                  min="0"
                  className="tabular-nums"
                  value={baseSalaryUsd}
                  onChange={(e) => setBaseSalaryUsd(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Comisión (%)</Label>
                <Input
                  type="number"
                  step="0.5"
                  min="0"
                  max="100"
                  className="tabular-nums"
                  value={commissionRatePct}
                  onChange={(e) => setCommissionRatePct(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Estado</Label>
                <SelectNative
                  value={empStatus}
                  onChange={(e) => setEmpStatus(e.target.value as typeof empStatus)}
                >
                  <option value="active">Activo</option>
                  <option value="inactive">Inactivo</option>
                  <option value="suspended">Suspendido</option>
                </SelectNative>
              </div>
            </div>

            {/* Optional real Auth login provisioning */}
            {!editingEmp?.user_id && adminLoginSupported && (
              <div className="rounded-2xl border border-[var(--border)] bg-[var(--brand-soft)]/70 p-3.5 space-y-3">
                <label className="flex items-start gap-2.5 text-xs cursor-pointer">
                  <input
                    type="checkbox"
                    checked={createLoginAccess}
                    onChange={(e) => setCreateLoginAccess(e.target.checked)}
                    className="mt-0.5 h-4 w-4 accent-[var(--brand)]"
                  />
                  <div>
                    <p className="font-bold flex items-center gap-1.5">
                      <KeyRound className="h-3.5 w-3.5 text-[var(--brand)]" />
                      Crear acceso para iniciar sesión en TCP POS
                    </p>
                    <p className="text-[var(--muted-foreground)] mt-0.5">
                      Crea su usuario real vinculado a este negocio y sucursal con los permisos de su rol.
                    </p>
                  </div>
                </label>

                {createLoginAccess && (
                  <div className="space-y-1.5 pt-1">
                    <Label>Contraseña inicial (mínimo 6 caracteres) *</Label>
                    <Input
                      type="password"
                      minLength={6}
                      required={createLoginAccess}
                      placeholder="Ej. Tienda2026*"
                      value={tempPassword}
                      onChange={(e) => setTempPassword(e.target.value)}
                    />
                  </div>
                )}
              </div>
            )}

            {editingEmp?.user_id && (
              <div className="rounded-2xl bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-700 dark:text-emerald-300 flex items-center gap-2 font-semibold">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                Este trabajador ya cuenta con usuario activo en TCP POS.
              </div>
            )}

            {/* Extra individual permissions toggle */}
            <div className="space-y-2">
              <button
                type="button"
                onClick={() => setShowExtraPerms((v) => !v)}
                className="text-xs font-bold text-[var(--brand)] hover:underline cursor-pointer"
              >
                {showExtraPerms
                  ? "Ocultar permisos individuales adicionales"
                  : `+ Permisos individuales adicionales (${customPerms.length})`}
              </button>

              {showExtraPerms && (
                <div className="rounded-2xl border border-[var(--border)] p-3 max-h-44 overflow-y-auto grid sm:grid-cols-2 gap-1.5 text-xs">
                  {permissions.map((p) => {
                    const checked = customPerms.includes(p.code);
                    return (
                      <label
                        key={p.id}
                        className="flex items-center gap-2 rounded-xl px-2 py-1.5 hover:bg-[var(--brand-soft)] cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setCustomPerms((prev) =>
                              checked
                                ? prev.filter((c) => c !== p.code)
                                : [...prev, p.code]
                            )
                          }
                          className="h-3.5 w-3.5 accent-[var(--brand)]"
                        />
                        <span className="truncate">{displayPermDesc(p)}</span>
                      </label>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setEmpModalOpen(false)}
              >
                Cancelar
              </Button>
              <Button type="submit" disabled={isPending}>
                {isPending ? "Guardando..." : "Guardar trabajador"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* MODAL 2: CREATE / EDIT CUSTOM ROLE */}
      <Dialog open={roleModalOpen} onOpenChange={setRoleModalOpen}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>
              {editingRole ? `Editar rol: ${editingRole.name}` : "Nuevo Rol Personalizado"}
            </DialogTitle>
            <DialogDescription>
              Crea perfiles a la medida de tu tienda retail (ej. Supervisor de Piso, Vendedor Mayorista, Almacenista).
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSaveRole} className="space-y-4">
            <div className="grid sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>Nombre del rol *</Label>
                <Input
                  required
                  placeholder="Ej. Supervisor de Tienda"
                  value={roleName}
                  onChange={(e) => setRoleName(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Descripción</Label>
                <Input
                  placeholder="Responsabilidades principales"
                  value={roleDesc}
                  onChange={(e) => setRoleDesc(e.target.value)}
                />
              </div>
            </div>

            <div className="space-y-2">
              <Label>Permisos autorizados ({selectedPermIds.length} seleccionados)</Label>
              <div className="max-h-64 overflow-y-auto rounded-2xl border border-[var(--border)] p-3 space-y-3">
                {permsByModule.map(([mod, list]) => (
                  <div key={mod} className="space-y-1">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-[var(--brand)]">
                      {MODULE_LABELS[mod] ?? mod}
                    </p>
                    <div className="grid sm:grid-cols-2 gap-1">
                      {list.map((p) => {
                        const checked = selectedPermIds.includes(p.id);
                        return (
                          <label
                            key={p.id}
                            className="flex items-center gap-2 rounded-xl px-2 py-1.5 hover:bg-[var(--brand-soft)] text-xs cursor-pointer"
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() =>
                                setSelectedPermIds((prev) =>
                                  checked
                                    ? prev.filter((id) => id !== p.id)
                                    : [...prev, p.id]
                                )
                              }
                              className="h-3.5 w-3.5 accent-[var(--brand)]"
                            />
                            <span>{displayPermDesc(p)}</span>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setRoleModalOpen(false)}
              >
                Cancelar
              </Button>
              <Button type="submit" disabled={isPending || selectedPermIds.length === 0}>
                {isPending ? "Guardando..." : "Guardar rol"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* MODAL 3: ASSIGN SHIFT */}
      <Dialog open={shiftModalOpen} onOpenChange={setShiftModalOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Asignar Turno Semanal</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleAddShift} className="space-y-3">
            <div className="space-y-1.5">
              <Label>Trabajador</Label>
              <SelectNative value={shiftEmpId} onChange={(e) => setShiftEmpId(e.target.value)}>
                {employees.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.full_name}
                  </option>
                ))}
              </SelectNative>
            </div>
            <div className="space-y-1.5">
              <Label>Día</Label>
              <SelectNative value={shiftDay} onChange={(e) => setShiftDay(e.target.value)}>
                {WEEKDAYS.map((day, idx) => (
                  <option key={day} value={idx}>
                    {day}
                  </option>
                ))}
              </SelectNative>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>Entrada</Label>
                <Input
                  type="time"
                  required
                  value={shiftStart}
                  onChange={(e) => setShiftStart(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Salida</Label>
                <Input
                  type="time"
                  required
                  value={shiftEnd}
                  onChange={(e) => setShiftEnd(e.target.value)}
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setShiftModalOpen(false)}>
                Cancelar
              </Button>
              <Button type="submit" disabled={isPending}>
                Guardar turno
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* MODAL 4: RECORD PAYROLL PAYMENT */}
      <Dialog open={payModalOpen} onOpenChange={setPayModalOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Registrar Pago a Trabajador</DialogTitle>
            <DialogDescription>
              Al elegir una cuenta de Caja/Bancos, el pago se descuenta automáticamente y se registra en Gastos de Nómina.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleRecordPayment} className="space-y-3.5">
            <div className="space-y-1.5">
              <Label>Trabajador</Label>
              <SelectNative value={payEmpId} onChange={(e) => setPayEmpId(e.target.value)}>
                {employees.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.full_name} ({e.position})
                  </option>
                ))}
              </SelectNative>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>Concepto</Label>
                <SelectNative
                  value={payType}
                  onChange={(e) => setPayType(e.target.value as typeof payType)}
                >
                  <option value="salary">Sueldo</option>
                  <option value="commission">Comisión</option>
                  <option value="bonus">Bonificación</option>
                  <option value="advance">Adelanto</option>
                </SelectNative>
              </div>
              <div className="space-y-1.5">
                <Label>Monto ($ USD)</Label>
                <Input
                  type="number"
                  step="0.01"
                  min="0.01"
                  required
                  className="tabular-nums font-bold"
                  value={payAmountUsd}
                  onChange={(e) => setPayAmountUsd(e.target.value)}
                />
              </div>
            </div>
            <p className="text-[11px] text-[var(--muted-foreground)] tabular-nums">
              Equivalente BCV actual:{" "}
              <strong className="text-[var(--brand)]">
                {formatVES(usdToVes(Number(payAmountUsd || 0), exchangeRate))}
              </strong>
            </p>
            <div className="space-y-1.5">
              <Label>Descontar de cuenta (Caja / Bancos)</Label>
              <SelectNative
                value={payAccountId}
                onChange={(e) => setPayAccountId(e.target.value)}
              >
                <option value="">Solo registro de nómina (no descontar cuenta)</option>
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} ({a.currency})
                  </option>
                ))}
              </SelectNative>
            </div>
            <div className="space-y-1.5">
              <Label>Observación</Label>
              <Input
                placeholder="Ej. Quincena 1 / Bono meta semanal"
                value={payNotes}
                onChange={(e) => setPayNotes(e.target.value)}
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setPayModalOpen(false)}>
                Cancelar
              </Button>
              <Button type="submit" disabled={isPending}>
                Confirmar pago
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
