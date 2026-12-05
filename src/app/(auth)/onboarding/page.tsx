"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Building2, RefreshCw, Rocket, FlaskConical } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { bootstrapBusinessAction } from "@/modules/auth/actions";

const BRAND_SWATCHES = [
  { name: "Caramelo TCP", hex: "#E07A16" },
  { name: "Naranja Intenso", hex: "#EA580C" },
  { name: "Rojo Carmesí", hex: "#DC2626" },
  { name: "Esmeralda", hex: "#059669" },
  { name: "Carbón Cálido", hex: "#1C1917" },
];

export default function OnboardingPage() {
  const router = useRouter();
  const [businessName, setBusinessName] = useState("Tu Combo Perrero");
  const [branchName, setBranchName] = useState("Sede Principal");
  const [taxId, setTaxId] = useState("");
  const [ownerFullName, setOwnerFullName] = useState("");
  const [bcvRate, setBcvRate] = useState("55.00");
  const [primaryColor, setPrimaryColor] = useState("#E07A16");
  const [loadDemoData, setLoadDemoData] = useState(false);
  const [fetchingBcv, setFetchingBcv] = useState(false);
  const [isPending, startTransition] = useTransition();

  async function handleFetchBcv() {
    setFetchingBcv(true);
    try {
      const res = await fetch("/api/exchange-rate/sync");
      const json = (await res.json()) as { rate?: number; provider?: string; error?: string };
      if (res.ok && json.rate) {
        setBcvRate(String(json.rate));
        toast.success(`Tasa oficial obtenida: Bs. ${json.rate} (${json.provider})`);
      } else {
        toast.error(json.error || "No se pudo consultar BCV automáticamente");
      }
    } catch {
      toast.error("No se pudo conectar para consultar la tasa BCV");
    } finally {
      setFetchingBcv(false);
    }
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    startTransition(async () => {
      const res = await bootstrapBusinessAction({
        businessName,
        branchName,
        taxId,
        ownerFullName,
        initialBcvRate: Number(bcvRate),
        primaryColor,
        loadDemoData,
      });

      if (res.error) {
        toast.error(res.error);
      } else {
        toast.success("¡Negocio inicializado con cuentas, cajas y multimoneda!");
        router.push("/");
        router.refresh();
      }
    });
  }

  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-[var(--background)]">
      <div className="w-full max-w-xl space-y-5">
        <div className="text-center space-y-1.5">
          <div
            className="mx-auto h-12 w-12 rounded-2xl text-white flex items-center justify-center font-bold text-lg shadow-sm"
            style={{ backgroundColor: primaryColor }}
          >
            TCP
          </div>
          <h1 className="text-2xl font-bold tracking-tight">
            Configura tu ecosistema TCP POS
          </h1>
          <p className="text-sm text-[var(--muted-foreground)]">
            Se crearán automáticamente tu sucursal, almacén, cuentas bancarias VE/USD, métodos de pago y caja principal.
          </p>
        </div>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Building2 className="h-5 w-5" style={{ color: primaryColor }} />
              Datos iniciales del negocio
            </CardTitle>
            <CardDescription>
              Podrás editar todo esto o agregar más sucursales desde Configuración.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="grid sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label htmlFor="ob-business">Nombre del negocio</Label>
                  <Input
                    id="ob-business"
                    required
                    value={businessName}
                    onChange={(e) => setBusinessName(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="ob-branch">Sucursal principal</Label>
                  <Input
                    id="ob-branch"
                    required
                    value={branchName}
                    onChange={(e) => setBranchName(e.target.value)}
                  />
                </div>
              </div>

              <div className="grid sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label htmlFor="ob-owner">Tu nombre completo</Label>
                  <Input
                    id="ob-owner"
                    required
                    placeholder="Nombre del administrador"
                    value={ownerFullName}
                    onChange={(e) => setOwnerFullName(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="ob-rif">RIF (opcional)</Label>
                  <Input
                    id="ob-rif"
                    placeholder="J-12345678-9"
                    value={taxId}
                    onChange={(e) => setTaxId(e.target.value)}
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="ob-bcv">Tasa de cambio inicial (Bs. / $1 USD)</Label>
                <div className="flex gap-2">
                  <Input
                    id="ob-bcv"
                    type="number"
                    step="0.0001"
                    min="0.01"
                    required
                    className="tabular-nums font-medium"
                    value={bcvRate}
                    onChange={(e) => setBcvRate(e.target.value)}
                  />
                  <Button
                    type="button"
                    variant="outline"
                    onClick={handleFetchBcv}
                    disabled={fetchingBcv}
                  >
                    <RefreshCw
                      className={`h-4 w-4 ${fetchingBcv ? "animate-spin" : ""}`}
                    />
                    Consultar BCV
                  </Button>
                </div>
              </div>

              <div className="space-y-2">
                <Label>Color principal de marca</Label>
                <div className="flex flex-wrap gap-2">
                  {BRAND_SWATCHES.map((swatch) => (
                    <button
                      key={swatch.hex}
                      type="button"
                      onClick={() => setPrimaryColor(swatch.hex)}
                      className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-xs font-medium transition-all cursor-pointer ${
                        primaryColor === swatch.hex
                          ? "border-zinc-900 dark:border-white ring-1 ring-zinc-900 dark:ring-white"
                          : "border-[var(--border)]"
                      }`}
                    >
                      <span
                        className="h-3.5 w-3.5 rounded-full"
                        style={{ backgroundColor: swatch.hex }}
                      />
                      {swatch.name}
                    </button>
                  ))}
                </div>
              </div>

              <label className="flex items-start gap-3 rounded-xl border border-[var(--border)] bg-[var(--muted)]/40 p-3.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={loadDemoData}
                  onChange={(e) => setLoadDemoData(e.target.checked)}
                  className="mt-0.5 h-4 w-4 accent-[var(--brand)]"
                />
                <div className="text-xs space-y-0.5">
                  <p className="font-semibold flex items-center gap-1.5">
                    <FlaskConical className="h-3.5 w-3.5 text-amber-600" />
                    Cargar catálogo y recetas de prueba (Tu Combo Perrero)
                  </p>
                  <p className="text-[var(--muted-foreground)] leading-relaxed">
                    Opcional. Se marcará visiblemente como <strong>MODO DEMO</strong> e incluye ingredientes con conversión kg→g, Perro Caliente Clásico, Combo 10 Perros sin doble descuento y bebidas. Podrás limpiarlo en un clic desde Configuración.
                  </p>
                </div>
              </label>

              <Button
                type="submit"
                size="lg"
                className="w-full"
                style={{ backgroundColor: primaryColor }}
                disabled={isPending}
              >
                <Rocket className="h-4 w-4" />
                {isPending ? "Inicializando TCP POS..." : "Crear mi negocio y empezar"}
              </Button>
            </form>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
