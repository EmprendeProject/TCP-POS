"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Building2, Plus } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { Branch } from "@/types/domain";
import { createBranchAction } from "./actions";

export function BranchesView({
  businessId,
  activeBranchId,
  branches,
}: {
  businessId: string;
  activeBranchId: string;
  branches: Branch[];
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [code, setCode] = useState(`SUC-0${branches.length + 1}`);
  const [address, setAddress] = useState("");
  const [phone, setPhone] = useState("");
  const [isPending, startTransition] = useTransition();

  function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    startTransition(async () => {
      const res = await createBranchAction({
        businessId,
        name,
        code,
        address,
        phone,
      });
      if (res.error) toast.error(res.error);
      else {
        toast.success("Sucursal creada con almacén y caja independiente");
        setName("");
        setOpen(false);
        router.refresh();
      }
    });
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Sucursales</h1>
          <p className="text-sm text-[var(--muted-foreground)]">
            Cada sede cuenta con inventario, almacén, cajas, ventas y reportes propios o consolidados.
          </p>
        </div>
        <Button onClick={() => setOpen(true)}>
          <Plus className="h-4 w-4" />
          Nueva sucursal
        </Button>
      </div>

      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {branches.map((b) => (
          <Card
            key={b.id}
            className={b.id === activeBranchId ? "border-[var(--brand)]" : ""}
          >
            <CardContent className="p-5 space-y-2.5">
              <div className="flex items-start justify-between">
                <div className="flex items-center gap-2.5">
                  <div className="h-10 w-10 rounded-xl bg-[var(--muted)] flex items-center justify-center">
                    <Building2 className="h-5 w-5 text-[var(--brand)]" />
                  </div>
                  <div>
                    <p className="font-semibold text-sm">{b.name}</p>
                    <p className="text-xs text-[var(--muted-foreground)]">{b.code}</p>
                  </div>
                </div>
                <div className="flex flex-col items-end gap-1">
                  {b.is_main && <Badge variant="brand">Principal</Badge>}
                  {b.id === activeBranchId && <Badge variant="success">Activa</Badge>}
                </div>
              </div>
              <p className="text-xs text-[var(--muted-foreground)]">
                {b.address || "Sin dirección configurada"}
                {b.phone ? ` · ${b.phone}` : ""}
              </p>
            </CardContent>
          </Card>
        ))}
      </div>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Crear Nueva Sucursal</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleCreate} className="space-y-3">
            <div className="grid grid-cols-3 gap-3">
              <div className="col-span-2 space-y-1.5">
                <Label>Nombre de sede</Label>
                <Input required placeholder="Ej. Sede Norte" value={name} onChange={(e) => setName(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label>Código</Label>
                <Input required value={code} onChange={(e) => setCode(e.target.value)} />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label>Dirección</Label>
              <Input value={address} onChange={(e) => setAddress(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label>Teléfono</Label>
              <Input value={phone} onChange={(e) => setPhone(e.target.value)} />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
                Cancelar
              </Button>
              <Button type="submit" disabled={isPending}>
                Crear sucursal
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
