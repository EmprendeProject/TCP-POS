import { getAppContext, requirePagePermission } from "@/lib/context";
import { EmployeesView } from "@/features/employees/employees-view";
import { getEmployeesData } from "@/features/employees/queries";

export const metadata = { title: "Equipo · TCP POS" };

export default async function TeamPage() {
  const ctx = await getAppContext();
  requirePagePermission(ctx, "employees.manage");
  const data = await getEmployeesData(ctx);
  return <EmployeesView data={data} businessName={ctx.businessName} />;
}
