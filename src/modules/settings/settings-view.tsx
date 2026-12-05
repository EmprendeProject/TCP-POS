"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { format } from "date-fns";
import { es } from "date-fns/locale";
import {
  Palette,
  FlaskConical,
  Trash2,
  Save,
  DollarSign,
  ShieldCheck,
} from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { formatRate } from "@/lib/currency";
import type { Business, ExchangeRate } from "@/types/domain";
import {
  clearDemoDataAction,
  loadDemoDataAction,
  updateBusinessSettingsAction,
} from "./actions";

const COLOR_PRESETS = [
  "#E07A16",
  "#EA580C",
  "#DC2626",
  "#059669",
  "#2563EB",
  "#1C1917",
];

export function SettingsView({
  business,
  branchId,
  warehouseId,
  receiptDisclaimer,
  rateHistory,
}: {
  business: Business;
  branchId: string;
  warehouseId: string;
  receiptDisclaimer: string;
  rateHistory: ExchangeRate[];
}) {
  const router = useRouter();
  const [name, setName] = useState(business.name);
  const [taxId, setTaxId] = useState(business.tax_id ?? "");
  const [phone, setPhone] = useState(business.phone ?? "");
  const [address, setAddress] = useState(business.address ?? "");
  const [primaryColor, setPrimaryColor] = useState(
    business.branding_json?.primaryColor || "#E07A16"
  );
  const [disclaimer, setDisclaimer] = useState(receiptDisclaimer);
  const [isPending, startTransition] = useTransition();

  function handleSave(e: React.FormEvent) {
    e.preventDefault();
    startTransition(async () => {
      const res = await updateBusinessSettingsAction({
        businessId: business.id,
        name,
        taxId,
        phone,
        address,
        primaryColor,
        fiscalDisclaimer: disclaimer,
      });
      if (res.error) toast.error(res.error);
      else {
        toast.success("Identidad y configuración actualizadas");
        router.refresh();
      }
    });
  }

  function handleLoadDemo() {
    startTransition(async () => {
      const res = await loadDemoDataAction(business.id, branchId, warehouseId);
      if (res.error) toast.error(res.error);
      else {
        toast.success("Catálogo de demostración de Tu Combo Perrero cargado");
        router.refresh();
      }
    });
  }

  function handleClearDemo() {
    startTransition(async () => {
      const res = await clearDemoDataAction(business.id);
      if (res.error) toast.error(res.error);
      else {
        toast.success("Datos de demostración eliminados. Entorno listo para producción.");
        router.refresh();
      }
    });
  }

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Configuración</h1>
        <p className="text-sm text-[var(--muted-foreground)]">
          Personaliza la identidad de marca, comprobantes internos no-fiscales, historial cambiario y entorno de pruebas.
        </p>
      </div>

      {/* Brand & General Settings */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Palette className="h-5 w-5 text-[var(--brand)]" />
            Identidad del Negocio y Comprobantes (Venezuela)
          </CardTitle>
          <CardDescription>
            Preparado para escala multi-negocio (SaaS) y futuras integraciones fiscales autorizadas.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSave} className="space-y-4">
            <div className="grid sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label>Nombre comercial</Label>
                <Input value={name} onChange={(e) => setName(e.target.value)} required />
              </div>
              <div className="space-y-1.5">
                <Label>RIF / Identificación Fiscal</Label>
                <Input
                  placeholder="J-12345678-9"
                  value={taxId}
                  onChange={(e) => setTaxId(e.target.value)}
                />
              </div>
            </div>

            <div className="grid sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label>Teléfono / WhatsApp del negocio</Label>
                <Input
                  placeholder="+58 412 000 0000"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Dirección</Label>
                <Input
                  placeholder="Dirección principal"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                />
              </div>
            </div>

            <div className="space-y-2">
              <Label>Color principal de la interfaz</Label>
              <div className="flex flex-wrap items-center gap-2">
                {COLOR_PRESETS.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    onClick={() => setPrimaryColor(hex)}
                    className={`h-8 w-8 rounded-lg border-2 transition-transform cursor-pointer ${
                      primaryColor === hex ? "scale-110 border-zinc-900 dark:border-white" : "border-transparent"
                    }`}
                    style={{ backgroundColor: hex }}
                  />
                ))}
                <Input
                  className="w-28 h-8 text-xs font-mono"
                  value={primaryColor}
                  onChange={(e) => setPrimaryColor(e.target.value)}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label className="flex items-center gap-1.5">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
                Leyenda legal de comprobante interno (No fiscal)
              </Label>
              <Input
                value={disclaimer}
                onChange={(e) => setDisclaimer(e.target.value)}
                required
              />
            </div>

            <div className="flex justify-end">
              <Button type="submit" disabled={isPending}>
                <Save className="h-4 w-4" />
                {isPending ? "Guardando..." : "Guardar configuración"}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {/* Demo Data Separation Card */}
      <Card className={business.is_demo ? "border-amber-500/40" : ""}>
        <CardHeader>
          <div className="flex items-center justify-between">
            <CardTitle className="flex items-center gap-2">
              <FlaskConical className="h-5 w-5 text-amber-600" />
              Datos de Demostración (Separados de Producción)
            </CardTitle>
            <Badge variant={business.is_demo ? "warning" : "success"}>
              {business.is_demo ? "MODO DEMO ACTIVO" : "PRODUCCIÓN LIMPIA"}
            </Badge>
          </div>
          <CardDescription>
            Puedes cargar el catálogo completo de ejemplo de <strong>Tu Combo Perrero</strong> (ingredientes con conversión kg→g, Perro Clásico, Combo 10 Perros anti-doble-descuento y bebidas) para probar el flujo, o eliminarlo completamente antes de operar en vivo.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-3">
          {!business.is_demo ? (
            <Button variant="outline" onClick={handleLoadDemo} disabled={isPending}>
              <FlaskConical className="h-4 w-4" />
              Cargar catálogo demo (Tu Combo Perrero)
            </Button>
          ) : (
            <Button variant="destructive" onClick={handleClearDemo} disabled={isPending}>
              <Trash2 className="h-4 w-4" />
              Limpiar todos los datos de demostración
            </Button>
          )}
        </CardContent>
      </Card>

      {/* Exchange Rate Audit History */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <DollarSign className="h-5 w-5 text-[var(--brand)]" />
            Historial Inmutable de Tasas de Cambio
          </CardTitle>
          <CardDescription>
            Cada venta conserva la tasa exacta vigente en su fecha de emisión.
          </CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-y border-[var(--border)] text-left text-xs text-[var(--muted-foreground)]">
                  <th className="p-3.5 font-medium">Fecha</th>
                  <th className="p-3.5 font-medium">Fuente</th>
                  <th className="p-3.5 font-medium text-right">Tasa (Bs. / $)</th>
                  <th className="p-3.5 font-medium">Estado</th>
                  <th className="p-3.5 font-medium">Nota</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {rateHistory.map((r) => (
                  <tr key={r.id}>
                    <td className="p-3.5 text-xs tabular-nums">
                      {format(new Date(r.effective_at), "dd MMM yyyy HH:mm", { locale: es })}
                    </td>
                    <td className="p-3.5 text-xs">{r.source}</td>
                    <td className="p-3.5 text-right font-bold tabular-nums">
                      Bs. {formatRate(r.rate)}
                    </td>
                    <td className="p-3.5">
                      <Badge variant={r.is_active ? "success" : "secondary"}>
                        {r.is_active ? "Activa" : "Histórica"}
                      </Badge>
                    </td>
                    <td className="p-3.5 text-xs text-[var(--muted-foreground)]">
                      {r.notes || "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
