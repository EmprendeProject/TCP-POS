import { ModuleRoadmapNotice } from "@/components/shared/phase-roadmap-card";

export default function ReceivablesPage() {
  return (
    <ModuleRoadmapNotice
      title="Cuentas por Cobrar"
      phase="Fase 2 — Finanzas Avanzadas"
      description="Control detallado de ventas a crédito, abonos parciales en USD o Bs. con tasa del día de pago, diferencias cambiarias y recordatorios por WhatsApp."
      readyTables={["debts", "customers", "financial_movements"]}
      plannedFeatures={[
        "Listado de saldos pendientes por cliente y antigüedad de vencimiento.",
        "Registro de abonos multimoneda acreditando directamente la cuenta bancaria o caja.",
        "Cálculo automático de diferencial cambiario al cobrar deudas en Bolívares.",
      ]}
      relatedLinks={[
        { label: "Ver Resumen Financiero", href: "/finance" },
        { label: "Ver Clientes", href: "/customers" },
      ]}
    />
  );
}
