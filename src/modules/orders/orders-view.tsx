"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { format } from "date-fns";
import { es } from "date-fns/locale";
import {
  ClipboardList,
  Search,
  Printer,
  Ban,
} from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Label, SelectNative } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { formatRate, formatUSD, formatVES } from "@/lib/currency";
import { ReceiptModal, type ReceiptData } from "@/components/shared/receipt-modal";
import { cancelSaleAction } from "@/modules/pos/actions";

export interface SaleOrderRecord {
  id: string;
  sale_number: string;
  order_type: string;
  status: "pending" | "completed" | "cancelled" | "refunded";
  exchange_rate_used: number;
  subtotal_usd: number;
  discount_usd: number;
  delivery_fee_usd: number;
  total_usd: number;
  total_ves: number;
  total_cost_usd: number;
  gross_profit_usd: number;
  notes: string | null;
  cancel_reason: string | null;
  created_at: string;
  channel?: { name: string } | null;
  customer?: { full_name: string; phone: string | null } | null;
  order?: { order_number: string; kds_status: string; responsible_name: string | null }[] | null;
  sale_items?: {
    product_name_snapshot: string;
    quantity: number;
    unit_price_usd: number;
    line_total_usd: number;
    notes: string | null;
  }[];
  payments?: {
    currency: "USD" | "VES";
    amount_original: number;
    reference_code: string | null;
    payment_method?: { name: string } | null;
  }[];
}

export function OrdersView({
  businessName,
  taxId,
  branchName,
  receiptDisclaimer,
  canCancel,
  sales,
}: {
  businessName: string;
  taxId: string | null;
  branchName: string;
  receiptDisclaimer: string;
  canCancel: boolean;
  sales: SaleOrderRecord[];
}) {
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [receipt, setReceipt] = useState<ReceiptData | null>(null);
  const [receiptOpen, setReceiptOpen] = useState(false);

  const [cancelTarget, setCancelTarget] = useState<SaleOrderRecord | null>(null);
  const [cancelReason, setCancelReason] = useState("");
  const [restoreStock, setRestoreStock] = useState(true);
  const [isPending, startTransition] = useTransition();

  const filtered = useMemo(() => {
    return sales.filter((s) => {
      if (statusFilter !== "all" && s.status !== statusFilter) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        return (
          s.sale_number.toLowerCase().includes(q) ||
          (s.customer?.full_name ?? "").toLowerCase().includes(q) ||
          (s.channel?.name ?? "").toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [sales, statusFilter, search]);

  function openReceipt(s: SaleOrderRecord) {
    const ord = s.order?.[0];
    setReceipt({
      businessName,
      taxId,
      branchName,
      saleNumber: s.sale_number,
      orderNumber: ord?.order_number,
      dateLabel: format(new Date(s.created_at), "dd/MM/yyyy HH:mm", { locale: es }),
      sellerName: ord?.responsible_name || "Cajero",
      customerName: s.customer?.full_name ?? null,
      customerPhone: s.customer?.phone ?? null,
      channelName: s.channel?.name ?? s.order_type,
      exchangeRate: Number(s.exchange_rate_used),
      subtotalUsd: Number(s.subtotal_usd),
      discountUsd: Number(s.discount_usd),
      deliveryFeeUsd: Number(s.delivery_fee_usd),
      totalUsd: Number(s.total_usd),
      totalVes: Number(s.total_ves),
      disclaimer: receiptDisclaimer,
      items: (s.sale_items ?? []).map((i) => ({
        name: i.product_name_snapshot,
        quantity: Number(i.quantity),
        unitPriceUsd: Number(i.unit_price_usd),
        lineTotalUsd: Number(i.line_total_usd),
        notes: i.notes ?? undefined,
      })),
      payments: (s.payments ?? []).map((p) => ({
        methodName: p.payment_method?.name ?? "Pago",
        currency: p.currency,
        amountOriginal: Number(p.amount_original),
        referenceCode: p.reference_code ?? undefined,
      })),
    });
    setReceiptOpen(true);
  }

  function handleConfirmCancel(e: React.FormEvent) {
    e.preventDefault();
    if (!cancelTarget) return;
    startTransition(async () => {
      const res = await cancelSaleAction({
        saleId: cancelTarget.id,
        reason: cancelReason,
        restoreInventory: restoreStock,
      });
      if (res.error) toast.error(res.error);
      else {
        toast.success(`Venta ${cancelTarget.sale_number} anulada con reversión auditada`);
        setCancelTarget(null);
        setCancelReason("");
        router.refresh();
      }
    });
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Pedidos y Ventas</h1>
        <p className="text-sm text-[var(--muted-foreground)]">
          Historial completo con tasa histórica congelada, ganancia bruta real, reimpresión de tickets y anulaciones autorizadas.
        </p>
      </div>

      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="h-4 w-4 text-[var(--muted-foreground)] absolute left-3 top-3" />
          <Input
            placeholder="Buscar por número de venta, cliente o canal..."
            className="pl-9"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <SelectNative
          className="sm:w-48"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
        >
          <option value="all">Todos los estados</option>
          <option value="completed">Completadas</option>
          <option value="pending">Pendientes</option>
          <option value="cancelled">Canceladas</option>
        </SelectNative>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          icon={ClipboardList}
          title="No hay pedidos registrados"
          description="Las ventas registradas desde el Punto de Venta aparecerán aquí con su costo histórico y estado de cocina."
        />
      ) : (
        <Card>
          <CardContent className="p-0">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-[var(--border)] text-left text-xs text-[var(--muted-foreground)]">
                    <th className="p-3.5 font-medium">Venta / Orden</th>
                    <th className="p-3.5 font-medium">Canal & Cliente</th>
                    <th className="p-3.5 font-medium">Estado</th>
                    <th className="p-3.5 font-medium text-right">Total USD / Bs.</th>
                    <th className="p-3.5 font-medium text-right">Ganancia Bruta</th>
                    <th className="p-3.5 font-medium text-right">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)]">
                  {filtered.map((s) => {
                    const ord = s.order?.[0];
                    return (
                      <tr key={s.id} className="hover:bg-[var(--muted)]/40">
                        <td className="p-3.5">
                          <p className="font-semibold tabular-nums">
                            {s.sale_number}{" "}
                            {ord?.order_number && (
                              <span className="text-[var(--brand)]">{ord.order_number}</span>
                            )}
                          </p>
                          <p className="text-xs text-[var(--muted-foreground)] tabular-nums">
                            {format(new Date(s.created_at), "dd MMM HH:mm", { locale: es })} · Tasa{" "}
                            {formatRate(s.exchange_rate_used)}
                          </p>
                        </td>
                        <td className="p-3.5">
                          <p className="font-medium text-xs">
                            {s.channel?.name ?? s.order_type}
                          </p>
                          <p className="text-xs text-[var(--muted-foreground)]">
                            {s.customer?.full_name ?? "Cliente general"}
                          </p>
                        </td>
                        <td className="p-3.5">
                          <div className="flex flex-col gap-1 items-start">
                            <Badge
                              variant={
                                s.status === "completed"
                                  ? "success"
                                  : s.status === "pending"
                                  ? "warning"
                                  : "destructive"
                              }
                            >
                              {s.status === "completed"
                                ? "Pagada"
                                : s.status === "pending"
                                ? "Pendiente"
                                : "Cancelada"}
                            </Badge>
                            {ord && (
                              <span className="text-[11px] text-[var(--muted-foreground)]">
                                Cocina: {ord.kds_status}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="p-3.5 text-right tabular-nums">
                          <p className="font-bold">{formatUSD(s.total_usd)}</p>
                          <p className="text-xs text-[var(--muted-foreground)]">
                            {formatVES(s.total_ves)}
                          </p>
                        </td>
                        <td className="p-3.5 text-right tabular-nums">
                          <p className="font-semibold text-emerald-600 dark:text-emerald-400">
                            {s.status === "cancelled" ? "—" : formatUSD(s.gross_profit_usd)}
                          </p>
                          <p className="text-[11px] text-[var(--muted-foreground)]">
                            Costo: {formatUSD(s.total_cost_usd)}
                          </p>
                        </td>
                        <td className="p-3.5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => openReceipt(s)}
                              title="Ver / imprimir comprobante o enviar WhatsApp"
                            >
                              <Printer className="h-3.5 w-3.5" />
                            </Button>
                            {canCancel && s.status !== "cancelled" && (
                              <Button
                                size="sm"
                                variant="ghost"
                                className="text-red-600 hover:bg-red-500/10"
                                onClick={() => setCancelTarget(s)}
                                title="Anular venta con autorización"
                              >
                                <Ban className="h-3.5 w-3.5" />
                              </Button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Cancel Sale Modal */}
      <Dialog
        open={Boolean(cancelTarget)}
        onOpenChange={(o) => !o && setCancelTarget(null)}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Anular Venta {cancelTarget?.sale_number}</DialogTitle>
            <DialogDescription>
              Esta operación genera asientos compensatorios auditados (nunca borra registros) y revierte el saldo de las cuentas acreditadas.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleConfirmCancel} className="space-y-4">
            <div className="space-y-1.5">
              <Label>Motivo de cancelación (obligatorio)</Label>
              <Input
                required
                placeholder="Ej. Error de cobro / Cliente canceló antes de preparar"
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
              />
            </div>

            <label className="flex items-center gap-2 text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={restoreStock}
                onChange={(e) => setRestoreStock(e.target.checked)}
                className="h-4 w-4 accent-[var(--brand)]"
              />
              Reintegrar ingredientes/productos al inventario (desmarcar si el alimento ya fue cocinado)
            </label>

            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="ghost"
                onClick={() => setCancelTarget(null)}
              >
                Volver
              </Button>
              <Button type="submit" variant="destructive" disabled={isPending}>
                Confirmar anulación
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      <ReceiptModal
        open={receiptOpen}
        onOpenChange={setReceiptOpen}
        receipt={receipt}
      />
    </div>
  );
}
