"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Users, Plus, Search } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { formatUSD } from "@/lib/currency";
import { quickCreateCustomerAction } from "@/modules/pos/actions";

export interface CustomerRow {
  id: string;
  full_name: string;
  phone: string | null;
  email: string | null;
  address: string | null;
  loyalty_points: number;
  total_orders: number;
  total_spent_usd: number;
  segment: string;
}

export function CustomersView({
  businessId,
  customers,
}: {
  businessId: string;
  customers: CustomerRow[];
}) {
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState(false);
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [address, setAddress] = useState("");
  const [isPending, startTransition] = useTransition();

  const filtered = customers.filter(
    (c) =>
      c.full_name.toLowerCase().includes(search.toLowerCase()) ||
      (c.phone ?? "").toLowerCase().includes(search.toLowerCase())
  );

  function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    startTransition(async () => {
      const res = await quickCreateCustomerAction({
        businessId,
        fullName,
        phone,
        address,
      });
      if (res.error) toast.error(res.error);
      else {
        toast.success("Cliente guardado");
        setFullName("");
        setPhone("");
        setAddress("");
        setOpen(false);
        router.refresh();
      }
    });
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Clientes y CRM</h1>
          <p className="text-sm text-[var(--muted-foreground)]">
            Base real de clientes con frecuencia, ticket acumulado, puntos de fidelidad y segmentación automática.
          </p>
        </div>
        <Button onClick={() => setOpen(true)}>
          <Plus className="h-4 w-4" />
          Nuevo cliente
        </Button>
      </div>

      <div className="relative max-w-md">
        <Search className="h-4 w-4 text-[var(--muted-foreground)] absolute left-3 top-3" />
        <Input
          placeholder="Buscar cliente por nombre o teléfono..."
          className="pl-9"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          icon={Users}
          title="Sin clientes registrados"
          description="Registra clientes desde aquí o directamente desde el Punto de Venta."
          action={
            <Button onClick={() => setOpen(true)}>
              <Plus className="h-4 w-4" />
              Registrar primer cliente
            </Button>
          }
        />
      ) : (
        <Card>
          <CardContent className="p-0">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-[var(--border)] text-left text-xs text-[var(--muted-foreground)]">
                    <th className="p-3.5 font-medium">Cliente</th>
                    <th className="p-3.5 font-medium">Contacto / Dirección</th>
                    <th className="p-3.5 font-medium">Segmento</th>
                    <th className="p-3.5 font-medium text-right">Pedidos</th>
                    <th className="p-3.5 font-medium text-right">Puntos</th>
                    <th className="p-3.5 font-medium text-right">Total Comprado</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)]">
                  {filtered.map((c) => (
                    <tr key={c.id} className="hover:bg-[var(--muted)]/40">
                      <td className="p-3.5 font-medium">{c.full_name}</td>
                      <td className="p-3.5 text-xs text-[var(--muted-foreground)]">
                        <p>{c.phone || "Sin teléfono"}</p>
                        {c.address && <p className="truncate max-w-xs">{c.address}</p>}
                      </td>
                      <td className="p-3.5">
                        <Badge
                          variant={
                            c.segment === "vip"
                              ? "brand"
                              : c.segment === "regular"
                              ? "success"
                              : "secondary"
                          }
                        >
                          {c.segment.toUpperCase()}
                        </Badge>
                      </td>
                      <td className="p-3.5 text-right tabular-nums">{c.total_orders}</td>
                      <td className="p-3.5 text-right tabular-nums font-medium text-[var(--brand)]">
                        {c.loyalty_points} pts
                      </td>
                      <td className="p-3.5 text-right tabular-nums font-semibold">
                        {formatUSD(c.total_spent_usd)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Registrar Cliente</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleAdd} className="space-y-3">
            <div className="space-y-1.5">
              <Label>Nombre completo</Label>
              <Input required value={fullName} onChange={(e) => setFullName(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label>Teléfono / WhatsApp</Label>
              <Input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+58 412..." />
            </div>
            <div className="space-y-1.5">
              <Label>Dirección</Label>
              <Input value={address} onChange={(e) => setAddress(e.target.value)} />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
                Cancelar
              </Button>
              <Button type="submit" disabled={isPending}>
                Guardar
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
