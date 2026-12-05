"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Truck, Plus } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { createSupplierAction } from "./actions";

export interface SupplierRow {
  id: string;
  name: string;
  tax_id: string | null;
  phone: string | null;
  email: string | null;
  payment_terms_days: number;
}

export function SuppliersView({
  businessId,
  suppliers,
}: {
  businessId: string;
  suppliers: SupplierRow[];
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [taxId, setTaxId] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [terms, setTerms] = useState("0");
  const [isPending, startTransition] = useTransition();

  function handleSave(e: React.FormEvent) {
    e.preventDefault();
    startTransition(async () => {
      const res = await createSupplierAction({
        businessId,
        name,
        taxId,
        phone,
        email,
        paymentTermsDays: Number(terms),
      });
      if (res.error) toast.error(res.error);
      else {
        toast.success("Proveedor registrado");
        setName("");
        setTaxId("");
        setPhone("");
        setEmail("");
        setOpen(false);
        router.refresh();
      }
    });
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Proveedores</h1>
          <p className="text-sm text-[var(--muted-foreground)]">
            Directorio de abastecimiento de insumos, condiciones de crédito y contacto directo.
          </p>
        </div>
        <Button onClick={() => setOpen(true)}>
          <Plus className="h-4 w-4" />
          Nuevo proveedor
        </Button>
      </div>

      {suppliers.length === 0 ? (
        <EmptyState
          icon={Truck}
          title="Sin proveedores registrados"
          description="Registra tus proveedores de panes, embutidos, vegetales y empaques."
          action={
            <Button onClick={() => setOpen(true)}>
              <Plus className="h-4 w-4" />
              Registrar proveedor
            </Button>
          }
        />
      ) : (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {suppliers.map((s) => (
            <Card key={s.id}>
              <CardContent className="p-4 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-semibold text-sm">{s.name}</p>
                    <p className="text-xs text-[var(--muted-foreground)]">
                      {s.tax_id || "Sin RIF"}
                    </p>
                  </div>
                  <Badge variant={s.payment_terms_days > 0 ? "info" : "secondary"}>
                    {s.payment_terms_days > 0 ? `Crédito ${s.payment_terms_days}d` : "Contado"}
                  </Badge>
                </div>
                <p className="text-xs text-[var(--muted-foreground)]">
                  {s.phone || "Sin teléfono"} {s.email ? `· ${s.email}` : ""}
                </p>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Nuevo Proveedor</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSave} className="space-y-3">
            <div className="space-y-1.5">
              <Label>Razón social / Nombre</Label>
              <Input required value={name} onChange={(e) => setName(e.target.value)} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>RIF</Label>
                <Input placeholder="J-..." value={taxId} onChange={(e) => setTaxId(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label>Días de crédito</Label>
                <Input type="number" min="0" value={terms} onChange={(e) => setTerms(e.target.value)} />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>Teléfono</Label>
                <Input value={phone} onChange={(e) => setPhone(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label>Correo</Label>
                <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
                Cancelar
              </Button>
              <Button type="submit" disabled={isPending}>
                Guardar proveedor
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
