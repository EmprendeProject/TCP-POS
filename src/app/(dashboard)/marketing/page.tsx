import { ModuleRoadmapNotice } from "@/components/shared/phase-roadmap-card";

export default function MarketingPage() {
  return (
    <ModuleRoadmapNotice
      title="Marketing, Promociones y Fidelización"
      phase="Fase 3 — CRM y Crecimiento"
      description="Motor de cupones, campañas por segmento (VIP, frecuentes, clientes inactivos) y recompensas por puntos acumulados en tus ventas POS."
      readyTables={["promotions", "customers"]}
      plannedFeatures={[
        "Cupones de descuento porcentuales o fijos con límite de usos y vigencia.",
        "Detección automática de clientes inactivos para campañas de recuperación por WhatsApp.",
        "Canje de puntos de fidelidad directamente desde el POS.",
      ]}
      relatedLinks={[
        { label: "Ver base de Clientes", href: "/customers" },
        { label: "Gestionar Combos y Precios", href: "/products" },
      ]}
    />
  );
}
