import Link from "next/link";
import { CheckCircle2, Clock, Plug, Sparkles, DollarSign, MessageCircle } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { getActiveGeminiModel, isGeminiConfigured } from "@/lib/ai/gemini";

export const dynamic = "force-dynamic";

export default function IntegrationsPage() {
  const geminiReady = isGeminiConfigured();

  const integrations = [
    {
      name: "Google Gemini AI (TCP AI + Base Chatbot)",
      description:
        "Motor de inteligencia empresarial conectado en servidor para análisis de inventario, márgenes, punto de equilibrio y futura atención al cliente.",
      status: geminiReady ? "connected" : "pending",
      statusLabel: geminiReady ? `Conectado (${getActiveGeminiModel()})` : "Sin API Key",
      icon: Sparkles,
      href: "/ai",
      actionLabel: "Abrir TCP AI",
    },
    {
      name: "Sincronización Tasa BCV (Venezuela)",
      description:
        "Consulta automática en servidor de la tasa oficial USD/VES con historial inmutable y respaldo manual autorizado.",
      status: "connected",
      statusLabel: "Activo en servidor",
      icon: DollarSign,
      href: "/settings",
      actionLabel: "Ver historial BCV",
    },
    {
      name: "WhatsApp Comprobantes & Chatbot Futuro",
      description:
        "Envío directo de comprobantes internos por WhatsApp ya activo desde POS. Conector oficial de WhatsApp Business API + chatbot con Gemini preparado en src/lib/ai/gemini.ts.",
      status: "partial",
      statusLabel: "Enlaces activos · API Fase 5",
      icon: MessageCircle,
      href: "/pos",
      actionLabel: "Ir al POS",
    },
    {
      name: "Verificación de Pagos VE, Delivery (Yummy) y Módulo Fiscal",
      description:
        "Arquitectura desacoplada mediante tabla public.integrations y webhooks firmados en servidor para pagos autorizados, pedidos externos e impresora/imprenta fiscal Venezuela.",
      status: "roadmap",
      statusLabel: "Planificado Fase 5",
      icon: Plug,
      href: null,
      actionLabel: null,
    },
  ];

  return (
    <div className="max-w-4xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Integraciones y API</h1>
        <p className="text-sm text-[var(--muted-foreground)]">
          Todas las credenciales privadas operan exclusivamente en variables de entorno del servidor, nunca en el navegador.
        </p>
      </div>

      <div className="grid md:grid-cols-2 gap-4">
        {integrations.map((item) => {
          const Icon = item.icon;
          return (
            <Card key={item.name} className="flex flex-col">
              <CardHeader className="pb-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="h-10 w-10 rounded-xl bg-[var(--muted)] flex items-center justify-center">
                    <Icon className="h-5 w-5 text-[var(--brand)]" />
                  </div>
                  <Badge
                    variant={
                      item.status === "connected"
                        ? "success"
                        : item.status === "partial"
                        ? "info"
                        : "secondary"
                    }
                  >
                    {item.status === "connected" ? (
                      <CheckCircle2 className="h-3 w-3" />
                    ) : (
                      <Clock className="h-3 w-3" />
                    )}
                    {item.statusLabel}
                  </Badge>
                </div>
                <CardTitle className="text-base pt-2">{item.name}</CardTitle>
                <CardDescription className="text-xs leading-relaxed">
                  {item.description}
                </CardDescription>
              </CardHeader>
              {item.href && item.actionLabel && (
                <CardContent className="mt-auto pt-0">
                  <Button variant="outline" size="sm" asChild>
                    <Link href={item.href}>{item.actionLabel}</Link>
                  </Button>
                </CardContent>
              )}
            </Card>
          );
        })}
      </div>
    </div>
  );
}
