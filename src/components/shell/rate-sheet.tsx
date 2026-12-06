"use client";

import { useEffect, useState, useTransition } from "react";
import { updateRateAction } from "@/features/settings/actions";
import { formatDay, formatRate, formatTime } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { NumberField, parseNumber } from "@/components/ui/field";
import { Sheet } from "@/components/ui/sheet";
import { useToast } from "@/components/ui/toast";

export function RateSheet({
  open,
  onClose,
  rate,
  updatedAt,
}: {
  open: boolean;
  onClose: () => void;
  rate: number;
  updatedAt: string | null;
}) {
  const toast = useToast();
  const [value, setValue] = useState("");
  const [error, setError] = useState<string>();
  const [saving, startSaving] = useTransition();

  useEffect(() => {
    if (open) {
      setValue(rate > 0 ? formatRate(rate) : "");
      setError(undefined);
    }
  }, [open, rate]);

  function save() {
    const parsed = parseNumber(value);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      setError("Ingresa una tasa válida, por ejemplo 36,50");
      return;
    }
    startSaving(async () => {
      const res = await updateRateAction(parsed);
      if (res.error) {
        setError(res.error);
        return;
      }
      toast.success(`Tasa actualizada a Bs ${formatRate(parsed)}`);
      onClose();
    });
  }

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Tasa del día"
      description={updatedAt ? `Última actualización: ${formatDay(updatedAt)}, ${formatTime(updatedAt)}` : "Bolívares por cada dólar"}
      footer={
        <Button block size="lg" loading={saving} onClick={save}>
          Guardar tasa
        </Button>
      }
    >
      <NumberField
        label="1 USD equivale a"
        prefix="Bs"
        inputSize="lg"
        value={value}
        onChange={(e) => {
          setValue(e.target.value);
          setError(undefined);
        }}
        onKeyDown={(e) => e.key === "Enter" && save()}
        error={error}
        hint="Se usa para mostrar precios en bolívares y registrar cobros en Bs."
        autoFocus
      />
    </Sheet>
  );
}
