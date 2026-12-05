"use client";

import { useState, useTransition } from "react";
import { RefreshCw, Check, DollarSign } from "lucide-react";
import { toast } from "sonner";
import { useRouter } from "next/navigation";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input, Label, SelectNative } from "@/components/ui/input";
import { formatRate } from "@/lib/currency";
import { updateExchangeRateAction } from "@/modules/currency/actions";
import type { ExchangeRate } from "@/types/domain";

export function RateModal({
  open,
  onOpenChange,
  businessId,
  currentRate,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  businessId: string;
  currentRate: ExchangeRate;
}) {
  const router = useRouter();
  const [rateValue, setRateValue] = useState(String(currentRate.rate));
  const [source, setSource] = useState<"bcv_official" | "custom_manual">(
    currentRate.source === "custom_manual" ? "custom_manual" : "bcv_official"
  );
  const [notes, setNotes] = useState("");
  const [syncing, setSyncing] = useState(false);
  const [isPending, startTransition] = useTransition();

  async function handleSyncBcv() {
    setSyncing(true);
    try {
      const res = await fetch("/api/exchange-rate/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ businessId }),
      });
      const json = (await res.json()) as {
        rate?: number;
        provider?: string;
        error?: string;
      };
      if (!res.ok || !json.rate) {
        toast.error(json.error || "No se pudo sincronizar la tasa BCV");
      } else {
        setRateValue(String(json.rate));
        toast.success(
          `Tasa BCV actualizada a Bs. ${formatRate(json.rate)} (${json.provider})`
        );
        router.refresh();
        onOpenChange(false);
      }
    } catch {
      toast.error("Error de red al consultar BCV");
    } finally {
      setSyncing(false);
    }
  }

  function handleSaveManual(e: React.FormEvent) {
    e.preventDefault();
    startTransition(async () => {
      const res = await updateExchangeRateAction({
        businessId,
        rate: Number(rateValue),
        source,
        notes,
      });
      if (res.error) {
        toast.error(res.error);
      } else {
        toast.success("Tasa cambiaria actualizada. Ventas históricas preservadas.");
        router.refresh();
        onOpenChange(false);
      }
    });
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <DollarSign className="h-5 w-5 text-[var(--brand)]" />
            Tasa de Cambio (USD → Bs.)
          </DialogTitle>
          <DialogDescription>
            Las transacciones pasadas conservan su tasa histórica original. Esta actualización aplica solo a nuevas operaciones.
          </DialogDescription>
        </DialogHeader>

        <div className="mb-4 rounded-2xl border border-[var(--border)] bg-[var(--brand-soft)] p-4 flex items-center justify-between gap-3">
          <div>
            <p className="text-xs text-[var(--muted-foreground)] font-medium">Tasa activa actual</p>
            <p className="text-xl font-bold tabular-nums">
              Bs. {formatRate(currentRate.rate)} <span className="text-xs font-normal text-[var(--muted-foreground)]">/ $1</span>
            </p>
          </div>
          <Button
            type="button"
            variant="soft"
            size="sm"
            onClick={handleSyncBcv}
            disabled={syncing}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${syncing ? "animate-spin" : ""}`} />
            {syncing ? "Consultando..." : "Sync BCV"}
          </Button>
        </div>

        <form onSubmit={handleSaveManual} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="rate-input">Nueva tasa (Bs. por $1 USD)</Label>
            <Input
              id="rate-input"
              type="number"
              step="0.0001"
              min="0.01"
              required
              value={rateValue}
              onChange={(e) => setRateValue(e.target.value)}
              className="tabular-nums font-medium"
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="rate-source">Tipo de tasa</Label>
            <SelectNative
              id="rate-source"
              value={source}
              onChange={(e) =>
                setSource(e.target.value as "bcv_official" | "custom_manual")
              }
            >
              <option value="bcv_official">Tasa Oficial BCV (Manual)</option>
              <option value="custom_manual">Tasa Personalizada Autorizada</option>
            </SelectNative>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="rate-notes">Observación (opcional)</Label>
            <Input
              id="rate-notes"
              placeholder="Ej. Publicación BCV del día"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="ghost"
              onClick={() => onOpenChange(false)}
            >
              Cancelar
            </Button>
            <Button type="submit" disabled={isPending}>
              <Check className="h-4 w-4" />
              {isPending ? "Guardando..." : "Aplicar tasa"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
