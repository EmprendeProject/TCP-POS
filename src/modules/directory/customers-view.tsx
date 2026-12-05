"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Users, Plus, Search, User } from "lucide-react";
import { Card } from "@/components/ui/card";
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

const SEGMENTS = [
  { id: "all", label: "Todos" },
  { id: "vip", label: "VIP" },
  { id: "regular", label: "Frecuentes" },
  { id: "new", label: "Nuevos" },
];

export function CustomersView({
  businessId,
  customers,
}: {
  businessId: string;
  customers: CustomerRow[];
}) {
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [segFilter, setSegFilter] = useState("all");
  const [open, setOpen] = useState(false);
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [address, setAddress] = useState("");
  const [isPending, startTransition] = useTransition();

  const filtered = customers.filter((c) => {
    if (segFilter !== "all" && c.segment !== segFilter) return false;
    return (
      c.full_name.toLowerCase().includes(search.toLowerCase()) ||
      (c.phone ?? "").toLowerCase().includes(search.toLowerCase())
    );
  });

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
    <div className="max-w-4xl mx-auto space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Clientes</h1>
          <p className="text-xs sm:text-sm text-[var(--muted-foreground)]">
            Historial de compras, puntos de fidelidad y segmentación automática.
          </p>
        </div>
        <Button onClick={() => setOpen(true)}>
          <Plus className="h-4 w-4" />
          Nuevo cliente
        </Button>
      </div>

      {/* Reference "Parties" style search + filter pills */}
      <div className="space-y-3">
        <div className="relative">
          <Search className="h-4 w-4 text-[var(--muted-foreground)] absolute left-4 top-3.5" />
          <Input
            placeholder="Buscar cliente por nombre o WhatsApp..."
            className="pl-11 rounded-full shadow-soft"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>

        <div className="flex gap-2 overflow-x-auto pb-1 no-scrollbar">
          {SEGMENTS.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => setSegFilter(s.id)}
              className={`shrink-0 rounded-full px-4 py-1.5 text-xs font-semibold cursor-pointer ${
                segFilter === s.id
                  ? "bg-[var(--brand)] text-white"
                  : "bg-[var(--brand-soft)] text-[var(--brand-ink)]"
              }`}
            >
              {s.label}
            </button>
          ))}
        </div>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          icon={Users}
          title="Sin clientes registrados"
          description="Registra clientes desde aquí o directamente desde el Punto de Venta."
          action={
            <Button onClick={() => setOpen(true)}>
              <Plus className="h-4 w-4" />
              Registrar cliente
            </Button>
          }
        />
      ) : (
        <Card className="rounded-3xl overflow-hidden divide-y divide-[var(--border)]">
          {filtered.map((c) => (
            <div
              key={c.id}
              className="px-4 sm:px-5 py-4 flex items-center justify-between gap-3 hover:bg-[var(--brand-soft)]/35 transition-colors"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="h-11 w-11 rounded-full bg-[var(--brand-soft)] text-[var(--brand)] flex items-center justify-center shrink-0">
                  <User className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <p className="font-bold text-sm truncate">{c.full_name}</p>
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
                  </div>
                  <p className="text-xs text-[var(--muted-foreground)] truncate">
                    {c.phone || "Sin teléfono"} {c.address ? `· ${c.address}` : ""}
                  </p>
                </div>
              </div>

              <div className="text-right tabular-nums shrink-0">
                <p className="font-bold text-sm">{formatUSD(c.total_spent_usd)}</p>
                <p className="text-[11px] text-[var(--brand)] font-semibold">
                  {c.total_orders} pedidos · {c.loyalty_points} pts
                </p>
              </div>
            </div>
          ))}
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
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>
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
