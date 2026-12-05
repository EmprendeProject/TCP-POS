import { ModuleRoadmapNotice } from "@/components/shared/phase-roadmap-card";

export default function ReportsPage() {
  return (
    <ModuleRoadmapNotice
      title="Reportes y Business Intelligence"
      phase="Fase 4 — BI y Exportaciones"
      description="Centro de analítica profunda con exportación real a Excel (.xlsx), CSV y PDF, mapas de horarios pico, rotación de inventario, mermas y comparativas multi-sucursal."
      readyTables={["sales", "sale_items", "inventory_movements", "financial_movements", "expenses"]}
      plannedFeatures={[
        "Exportador real a Excel, CSV y PDF con filtros avanzados por fecha, sucursal y canal.",
        "Análisis de horarios de mayor demanda y rentabilidad neta por canal (incluyendo comisiones).",
        "Reportes de rotación de inventario, desperdicios y desempeño de vendedores.",
      ]}
      relatedLinks={[
        { label: "Ver indicadores en vivo en Inicio", href: "/" },
        { label: "Ver Estado de Resultados (P&L)", href: "/finance" },
      ]}
    />
  );
}
