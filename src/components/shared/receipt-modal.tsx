"use client";

import { Printer, MessageCircle, CheckCircle2 } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { formatRate, formatUSD, formatVES } from "@/lib/currency";

export interface ReceiptData {
  businessName: string;
  taxId?: string | null;
  branchName: string;
  saleNumber: string;
  orderNumber?: string;
  dateLabel: string;
  sellerName: string;
  customerName?: string | null;
  customerPhone?: string | null;
  channelName: string;
  exchangeRate: number;
  subtotalUsd: number;
  discountUsd: number;
  deliveryFeeUsd: number;
  totalUsd: number;
  totalVes: number;
  disclaimer: string;
  items: {
    name: string;
    quantity: number;
    unitPriceUsd: number;
    lineTotalUsd: number;
    addons?: { name: string; price_usd: number }[];
    notes?: string;
  }[];
  payments: {
    methodName: string;
    currency: "USD" | "VES";
    amountOriginal: number;
    referenceCode?: string;
  }[];
}

export function ReceiptModal({
  open,
  onOpenChange,
  receipt,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  receipt: ReceiptData | null;
}) {
  if (!receipt) return null;

  function buildWhatsAppUrl() {
    if (!receipt) return "#";
    const lines = [
      `*${receipt.businessName}*`,
      `${receipt.branchName} · Orden ${receipt.orderNumber ?? receipt.saleNumber}`,
      `Comprobante: ${receipt.saleNumber} | ${receipt.dateLabel}`,
      `Canal: ${receipt.channelName}`,
      receipt.customerName ? `Cliente: ${receipt.customerName}` : null,
      "------------------------------",
      ...receipt.items.map(
        (i) =>
          `${i.quantity}x ${i.name} — ${formatUSD(i.lineTotalUsd)}${
            i.notes ? ` (${i.notes})` : ""
          }`
      ),
      "------------------------------",
      receipt.discountUsd > 0 ? `Descuento: -${formatUSD(receipt.discountUsd)}` : null,
      receipt.deliveryFeeUsd > 0 ? `Delivery: ${formatUSD(receipt.deliveryFeeUsd)}` : null,
      `*TOTAL USD: ${formatUSD(receipt.totalUsd)}*`,
      `*TOTAL Bs.: ${formatVES(receipt.totalVes)}*`,
      `Tasa aplicada: Bs. ${formatRate(receipt.exchangeRate)} / $`,
      "------------------------------",
      `_${receipt.disclaimer}_`,
    ].filter(Boolean);

    const text = encodeURIComponent(lines.join("\n"));
    const cleanPhone = (receipt.customerPhone ?? "").replace(/[^\d]/g, "");
    return cleanPhone
      ? `https://wa.me/${cleanPhone}?text=${text}`
      : `https://wa.me/?text=${text}`;
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-emerald-600 dark:text-emerald-400">
            <CheckCircle2 className="h-5 w-5" />
            Venta registrada · {receipt.saleNumber}
          </DialogTitle>
        </DialogHeader>

        {/* Printable 80mm thermal internal receipt */}
        <div
          id="tcp-thermal-receipt"
          className="rounded-xl border border-[var(--border)] bg-white text-zinc-900 p-4 font-mono text-xs space-y-2.5"
        >
          <div className="text-center border-b border-dashed border-zinc-300 pb-2.5">
            <p className="text-sm font-bold uppercase">{receipt.businessName}</p>
            {receipt.taxId && <p className="text-[11px]">RIF: {receipt.taxId}</p>}
            <p className="text-[11px]">{receipt.branchName}</p>
            <p className="mt-1 font-semibold">
              {receipt.saleNumber} {receipt.orderNumber ? `· Orden ${receipt.orderNumber}` : ""}
            </p>
            <p className="text-[10px] text-zinc-600">
              {receipt.dateLabel} · {receipt.channelName}
            </p>
            <p className="text-[10px] text-zinc-600">
              Atendido por: {receipt.sellerName}
              {receipt.customerName ? ` · Cliente: ${receipt.customerName}` : ""}
            </p>
          </div>

          <div className="space-y-1.5 border-b border-dashed border-zinc-300 pb-2.5">
            {receipt.items.map((item, idx) => (
              <div key={idx}>
                <div className="flex justify-between gap-2">
                  <span>
                    {item.quantity}x {item.name}
                  </span>
                  <span className="tabular-nums shrink-0 font-semibold">
                    {formatUSD(item.lineTotalUsd)}
                  </span>
                </div>
                {item.addons && item.addons.length > 0 && (
                  <p className="text-[10px] text-zinc-600 pl-3">
                    + {item.addons.map((a) => a.name).join(", ")}
                  </p>
                )}
                {item.notes && (
                  <p className="text-[10px] text-zinc-600 pl-3 italic">
                    Nota: {item.notes}
                  </p>
                )}
              </div>
            ))}
          </div>

          <div className="space-y-1 border-b border-dashed border-zinc-300 pb-2.5 tabular-nums">
            <div className="flex justify-between">
              <span>Subtotal</span>
              <span>{formatUSD(receipt.subtotalUsd)}</span>
            </div>
            {receipt.discountUsd > 0 && (
              <div className="flex justify-between text-emerald-700">
                <span>Descuento</span>
                <span>-{formatUSD(receipt.discountUsd)}</span>
              </div>
            )}
            {receipt.deliveryFeeUsd > 0 && (
              <div className="flex justify-between">
                <span>Delivery</span>
                <span>{formatUSD(receipt.deliveryFeeUsd)}</span>
              </div>
            )}
            <div className="flex justify-between text-sm font-bold pt-1">
              <span>TOTAL USD</span>
              <span>{formatUSD(receipt.totalUsd)}</span>
            </div>
            <div className="flex justify-between text-xs font-bold">
              <span>TOTAL Bs.</span>
              <span>{formatVES(receipt.totalVes)}</span>
            </div>
            <p className="text-[10px] text-zinc-600 text-right">
              Tasa aplicada: Bs. {formatRate(receipt.exchangeRate)} / $
            </p>
          </div>

          {receipt.payments.length > 0 && (
            <div className="space-y-1 border-b border-dashed border-zinc-300 pb-2 text-[11px]">
              <p className="font-semibold">Pagos recibidos:</p>
              {receipt.payments.map((p, idx) => (
                <div key={idx} className="flex justify-between tabular-nums">
                  <span>
                    {p.methodName}
                    {p.referenceCode ? ` (Ref: ${p.referenceCode})` : ""}
                  </span>
                  <span>
                    {p.currency === "USD"
                      ? formatUSD(p.amountOriginal)
                      : formatVES(p.amountOriginal)}
                  </span>
                </div>
              ))}
            </div>
          )}

          <p className="text-[10px] text-center font-semibold text-zinc-700 pt-1 leading-snug">
            {receipt.disclaimer}
          </p>
        </div>

        <div className="grid grid-cols-2 gap-2 pt-2">
          <Button variant="outline" onClick={() => window.print()}>
            <Printer className="h-4 w-4" />
            Imprimir ticket
          </Button>
          <Button variant="success" asChild>
            <a href={buildWhatsAppUrl()} target="_blank" rel="noopener noreferrer">
              <MessageCircle className="h-4 w-4" />
              Enviar WhatsApp
            </a>
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
