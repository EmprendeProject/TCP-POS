"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { format } from "date-fns";
import { es } from "date-fns/locale";
import {
  ClipboardList,
  Search,
  Printer,
  Ban,
  Plus,
  PackageCheck,
  ShoppingCart,
} from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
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

const STATUS_PILLS = [
  { id: "all", label: "Todas" },
  { id: "completed", label: "Pagadas" },
  { id: "pending", label: "Pendientes" },
  { id: "cancelled", label: "Canceladas" },
];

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
    <div className="max-w-4xl mx-auto space-y-5">
      {/* Header + Quick Pill Actions matching Reference "Transactions" */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Pedidos y Transacciones</h1>
          <p className="text-xs sm:text-sm text-[var(--muted-foreground)]">
            Historial con tasa congelada, ganancia bruta real, ticket interno y anulaciones auditadas.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="soft" size="sm" asChild>
            <Link href="/kitchen">
              <PackageCheck className="h-4 w-4" />
              Despacho
            </Link>
          </Button>
          <Button size="sm" asChild>
            <Link href="/pos">
              <Plus className="h-4 w-4" />
              Nueva venta
            </Link>
          </Button>
        </div>
      </div>

      {/* Pill Search + Status Pills */}
      <div className="space-y-3">
        <div className="relative">
          <Search className="h-4 w-4 text-[var(--muted-foreground)] absolute left-4 top-3.5" />
          <Input
            placeholder="Buscar por número de venta, cliente o canal..."
            className="pl-11 rounded-full shadow-soft"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>

        <div className="flex gap-2 overflow-x-auto pb-1 no-scrollbar">
          {STATUS_PILLS.map((pill) => (
            <button
              key={pill.id}
              type="button"
              onClick={() => setStatusFilter(pill.id)}
              className={`shrink-0 rounded-full px-4 py-1.5 text-xs font-semibold transition-all cursor-pointer ${
                statusFilter === pill.id
                  ? "bg-[var(--brand)] text-white"
                  : "bg-[var(--card)] border border-[var(--border)] text-[var(--muted-foreground)]"
              }`}
            >
              {pill.label}
            </button>
          ))}
        </div>
      </div>

      {/* Clean Mobile-First Transaction List */}
      {filtered.length === 0 ? (
        <EmptyState
          icon={ClipboardList}
          title="Sin transacciones registradas"
          description="Las ventas registradas en el Punto de Venta aparecerán aquí al instante."
          action={
            <Button asChild>
              <Link href="/pos">
                <ShoppingCart className="h-4 w-4" />
                Ir al Punto de Venta
              </Link>
            </Button>
          }
        />
      ) : (
        <Card className="rounded-3xl overflow-hidden divide-y divide-[var(--border)]">
          {filtered.map((s) => {
            const ord = s.order?.[0];
            return (
              <div
                key={s.id}
                className="px-4 sm:px-5 py-4 flex items-center justify-between gap-3 hover:bg-[var(--brand-soft)]/35 transition-colors"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex items-center gap-2 text-[11px] font-semibold text-[var(--brand)] tabular-nums">
                    <span>{s.sale_number}</span>
                    {ord?.order_number && <span>· Orden {ord.order_number}</span>}
                  </div>
                  <p className="font-bold text-sm sm:text-base truncate">
                    {s.customer?.full_name || s.channel?.name || "Venta POS"}
                  </p>
                  <p className="text-[11px] text-[var(--muted-foreground)] tabular-nums flex flex-wrap items-center gap-x-2">
                    <span>
                      {format(new Date(s.created_at), "dd MMM yyyy · hh:mm a", { locale: es })}
                    </span>
                    <span>· {s.channel?.name ?? s.order_type}</span>
                    <span>· Tasa {formatRate(s.exchange_rate_used)}</span>
                    {s.status !== "cancelled" && (
                      <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                        · Ganancia {formatUSD(s.gross_profit_usd)}
                      </span>
                    )}
                  </p>
                </div>

                <div className="flex items-center gap-2 sm:gap-3 shrink-0">
                  <div className="text-right tabular-nums">
                    <p className="font-bold text-sm sm:text-base">
                      {formatUSD(s.total_usd)}
                    </p>
                    <p className="text-[11px] text-[var(--muted-foreground)]">
                      {formatVES(s.total_ves)}
                    </p>
                    <div className="mt-1 flex justify-end">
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
                    </div>
                  </div>

                  <div className="flex flex-col gap-1">
                    <button
                      type="button"
                      onClick={() => openReceipt(s)}
                      className="h-8 w-8 rounded-full bg-[var(--brand-soft)] text-[var(--brand-ink)] flex items-center justify-center hover:brightness-95 cursor-pointer"
                      title="Ver / imprimir comprobante o enviar WhatsApp"
                    >
                      <Printer className="h-3.5 w-3.5" />
                    </button>
                    {canCancel && s.status !== "cancelled" && (
                      <button
                        type="button"
                        onClick={() => setCancelTarget(s)}
                        className="h-8 w-8 rounded-full bg-red-500/10 text-red-600 flex items-center justify-center hover:bg-red-500/20 cursor-pointer"
                        title="Anular venta"
                      >
                        <Ban className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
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
              Genera asientos compensatorios auditados y revierte el saldo de las cuentas acreditadas.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleConfirmCancel} className="space-y-4">
            <div className="space-y-1.5">
              <Label>Motivo de cancelación (obligatorio)</Label>
              <Input
                required
                placeholder="Ej. Error de cobro / Cliente canceló"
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
              Reintegrar ingredientes/productos al inventario
            </label>

            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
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
