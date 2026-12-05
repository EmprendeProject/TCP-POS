import { ModuleRoadmapNotice } from "@/components/shared/phase-roadmap-card";

export default function PurchasesPage() {
  return (
    <ModuleRoadmapNotice
      title="Compras y Órdenes de Abastecimiento"
      phase="Fase 2 — Finanzas Avanzadas y Abastecimiento"
      description="Este módulo centralizará órdenes de compra formales a proveedores, recepción por factura con historial comparativo de precios y generación automática de Cuentas por Pagar. Mientras tanto, ya puedes registrar entradas de compra con conversión kg→g y recálculo automático de costos desde Inventario."
      readyTables={["purchases", "purchase_items", "suppliers", "debts"]}
      plannedFeatures={[
        "Creación de órdenes de compra (Borrador → Ordenada → Recibida) con múltiples ítems.",
        "Comparativa histórica de precios por proveedor y sugerencias automáticas de reposición.",
        "Registro de compras a crédito con alertas de vencimiento y pagos parciales.",
      ]}
      relatedLinks={[
        { label: "Registrar entrada de compra en Inventario", href: "/inventory" },
        { label: "Administrar Proveedores", href: "/suppliers" },
      ]}
    />
  );
}
