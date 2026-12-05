import { ModuleRoadmapNotice } from "@/components/shared/phase-roadmap-card";

export default function PayablesPage() {
  return (
    <ModuleRoadmapNotice
      title="Cuentas por Pagar"
      phase="Fase 2 — Finanzas Avanzadas"
      description="Gestión de compromisos con proveedores, gastos fijos programados, fechas de vencimiento y programación de pagos desde tus cuentas bancarias."
      readyTables={["debts", "suppliers", "expenses", "financial_movements"]}
      plannedFeatures={[
        "Calendario de vencimientos a proveedores y servicios fijos.",
        "Abonos totales o parciales impactando saldo bancario real.",
        "Alertas automáticas antes del vencimiento de facturas.",
      ]}
      relatedLinks={[
        { label: "Registrar gasto en Ingresos y Gastos", href: "/finance/movements" },
        { label: "Ver Proveedores", href: "/suppliers" },
      ]}
    />
  );
}
