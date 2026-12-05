import { getAppContext } from "@/lib/auth/context";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Shield, UserCog } from "lucide-react";

export const dynamic = "force-dynamic";

export default async function EmployeesPage() {
  const ctx = await getAppContext();
  const supabase = await createServerSupabaseClient();

  const [empRes, rolesRes] = await Promise.all([
    supabase
      .from("employees")
      .select("id, full_name, position, phone, email, status, roles(name, code)")
      .eq("business_id", ctx.business.id)
      .order("created_at", { ascending: true }),
    supabase
      .from("roles")
      .select("id, code, name, description")
      .or(`business_id.is.null,business_id.eq.${ctx.business.id}`)
      .order("name", { ascending: true }),
  ]);

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const employees = (empRes.data ?? []) as any[];
  const roles = rolesRes.data ?? [];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Empleados y Roles (RBAC)</h1>
        <p className="text-sm text-[var(--muted-foreground)]">
          Control de acceso real respaldado en PostgreSQL RLS con 8 perfiles operativos preconfigurados.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <UserCog className="h-4 w-4 text-[var(--brand)]" />
            Equipo activo ({employees.length})
          </CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-y border-[var(--border)] text-left text-xs text-[var(--muted-foreground)]">
                  <th className="p-3.5 font-medium">Nombre</th>
                  <th className="p-3.5 font-medium">Cargo</th>
                  <th className="p-3.5 font-medium">Rol RBAC</th>
                  <th className="p-3.5 font-medium">Estado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {employees.map((e) => (
                  <tr key={e.id}>
                    <td className="p-3.5 font-medium">{e.full_name}</td>
                    <td className="p-3.5 text-xs text-[var(--muted-foreground)]">{e.position}</td>
                    <td className="p-3.5">
                      <Badge variant="brand">{e.roles?.name ?? "Operador"}</Badge>
                    </td>
                    <td className="p-3.5">
                      <Badge variant={e.status === "active" ? "success" : "secondary"}>
                        {e.status === "active" ? "Activo" : e.status}
                      </Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Shield className="h-4 w-4 text-emerald-600" />
            Matriz de Roles del Sistema
          </CardTitle>
          <CardDescription>
            Invitaciones, horarios, asistencia y comisiones automáticas se activan en Fase 3 sobre estas tablas ya creadas.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {roles.map((r) => (
            <div key={r.id} className="rounded-xl border border-[var(--border)] p-3.5 space-y-1">
              <p className="font-semibold text-sm">{r.name}</p>
              <p className="text-xs text-[var(--muted-foreground)] leading-relaxed">
                {r.description}
              </p>
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}
