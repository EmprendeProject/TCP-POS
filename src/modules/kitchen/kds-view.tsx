"use client";

import { useEffect, useState, useTransition } from "react";
import { toast } from "sonner";
import {
  PackageCheck,
  Clock,
  Box,
  CheckCircle2,
  Truck,
  Radio,
} from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { createClient } from "@/lib/supabase/client";
import { updateOrderStatusAction } from "./actions";

export interface KdsOrderRow {
  id: string;
  sale_id: string;
  order_number: string;
  kds_status: "received" | "preparing" | "ready" | "on_the_way" | "delivered" | "cancelled";
  channel_name: string;
  order_type: string;
  customer_name: string | null;
  delivery_address: string | null;
  payment_status: "paid" | "pending" | "refunded";
  items_summary_json: {
    name: string;
    quantity: number;
    notes?: string;
    addons?: { name: string }[];
  }[];
  notes: string | null;
  responsible_name: string | null;
  received_at: string;
  prep_time_seconds: number | null;
}

const COLUMNS: {
  status: KdsOrderRow["kds_status"];
  title: string;
  nextStatus: KdsOrderRow["kds_status"];
  nextLabel: string;
  accent: string;
}[] = [
  {
    status: "received",
    title: "Recibido",
    nextStatus: "preparing",
    nextLabel: "Iniciar empaque",
    accent: "border-t-blue-500",
  },
  {
    status: "preparing",
    title: "Empacando / Preparando",
    nextStatus: "ready",
    nextLabel: "Listo para entrega",
    accent: "border-t-amber-500",
  },
  {
    status: "ready",
    title: "Listo para entregar",
    nextStatus: "on_the_way",
    nextLabel: "Enviar / Despachar",
    accent: "border-t-emerald-500",
  },
  {
    status: "on_the_way",
    title: "En camino",
    nextStatus: "delivered",
    nextLabel: "Confirmar entrega",
    accent: "border-t-purple-500",
  },
];

export function KdsView({
  businessId,
  branchId,
  initialOrders,
}: {
  businessId: string;
  branchId: string;
  initialOrders: KdsOrderRow[];
}) {
  const [orders, setOrders] = useState<KdsOrderRow[]>(initialOrders);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [realtimeLive, setRealtimeLive] = useState(false);
  const [isPending, startTransition] = useTransition();

  // Live 15s clock tick for preparation timers
  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 15000);
    return () => clearInterval(timer);
  }, []);

  // Supabase Realtime subscription for instant POS -> KDS updates
  useEffect(() => {
    let supabase;
    try {
      supabase = createClient();
    } catch {
      return;
    }

    const channel = supabase
      .channel(`kds-${branchId}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "orders",
          filter: `business_id=eq.${businessId}`,
        },
        (payload) => {
          if (payload.eventType === "INSERT") {
            const newOrder = payload.new as KdsOrderRow;
            if ((payload.new as { branch_id?: string }).branch_id === branchId) {
              setOrders((prev) =>
                prev.some((o) => o.id === newOrder.id) ? prev : [newOrder, ...prev]
              );
              toast.info(`Nuevo pedido para despacho: ${newOrder.order_number}`);
            }
          } else if (payload.eventType === "UPDATE") {
            const updated = payload.new as KdsOrderRow;
            setOrders((prev) =>
              prev.map((o) => (o.id === updated.id ? { ...o, ...updated } : o))
            );
          } else if (payload.eventType === "DELETE") {
            const oldId = (payload.old as { id?: string }).id;
            setOrders((prev) => prev.filter((o) => o.id !== oldId));
          }
        }
      )
      .subscribe((status) => {
        setRealtimeLive(status === "SUBSCRIBED");
      });

    return () => {
      supabase.removeChannel(channel);
    };
  }, [businessId, branchId]);

  function advanceOrder(order: KdsOrderRow, nextStatus: KdsOrderRow["kds_status"]) {
    // Skip "on_the_way" for dine_in / takeaway
    const effectiveNext =
      order.kds_status === "ready" &&
      nextStatus === "on_the_way" &&
      (order.order_type === "dine_in" || order.order_type === "takeaway")
        ? "delivered"
        : nextStatus;

    // Optimistic UI update
    setOrders((prev) =>
      prev.map((o) => (o.id === order.id ? { ...o, kds_status: effectiveNext } : o))
    );

    startTransition(async () => {
      const res = await updateOrderStatusAction(order.id, effectiveNext);
      if (res.error) {
        toast.error(res.error);
      }
    });
  }

  function formatElapsed(isoDate: string) {
    const mins = Math.max(0, Math.floor((nowMs - new Date(isoDate).getTime()) / 60000));
    if (mins < 60) return `${mins} min`;
    const hrs = Math.floor(mins / 60);
    return `${hrs}h ${mins % 60}m`;
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
            <PackageCheck className="h-6 w-6 text-[var(--brand)]" />
            Despacho y Entrega en Tiempo Real
          </h1>
          <p className="text-sm text-[var(--muted-foreground)]">
            Cada venta del POS entra aquí al instante para empaque, retiro en tienda o envío por delivery.
          </p>
        </div>

        <Badge variant={realtimeLive ? "success" : "secondary"} className="w-fit py-1">
          <Radio className={`h-3.5 w-3.5 ${realtimeLive ? "animate-pulse" : ""}`} />
          {realtimeLive ? "Sincronizado en vivo" : "Conectando Realtime..."}
        </Badge>
      </div>

      {/* 4-Column KDS Kanban Board */}
      <div className="grid md:grid-cols-2 xl:grid-cols-4 gap-4 items-start">
        {COLUMNS.map((col) => {
          const colOrders = orders.filter((o) => o.kds_status === col.status);
          return (
            <div key={col.status} className="space-y-3">
              <div className="flex items-center justify-between px-1">
                <h2 className="text-sm font-semibold flex items-center gap-2">
                  {col.status === "preparing" && <Box className="h-4 w-4 text-amber-500" />}
                  {col.status === "ready" && <CheckCircle2 className="h-4 w-4 text-emerald-500" />}
                  {col.status === "on_the_way" && <Truck className="h-4 w-4 text-purple-500" />}
                  {col.title}
                </h2>
                <Badge variant="secondary" className="tabular-nums">
                  {colOrders.length}
                </Badge>
              </div>

              <div className="space-y-3 min-h-[200px]">
                {colOrders.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-[var(--border)] p-6 text-center text-xs text-[var(--muted-foreground)]">
                    Sin pedidos en {col.title.toLowerCase()}
                  </div>
                ) : (
                  colOrders.map((order) => {
                    const mins = Math.floor(
                      (nowMs - new Date(order.received_at).getTime()) / 60000
                    );
                    const isDelayed = mins >= 15;
                    const isLocalPickup =
                      order.order_type === "dine_in" || order.order_type === "takeaway";

                    return (
                      <Card
                        key={order.id}
                        className={`border-t-4 ${col.accent} overflow-hidden`}
                      >
                        <CardContent className="p-4 space-y-3">
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <p className="text-lg font-bold tracking-tight tabular-nums leading-none">
                                {order.order_number}
                              </p>
                              <p className="text-xs text-[var(--muted-foreground)] mt-1">
                                {order.channel_name}
                                {order.customer_name ? ` · ${order.customer_name}` : ""}
                              </p>
                            </div>
                            <div className="flex flex-col items-end gap-1">
                              <Badge
                                variant={isDelayed ? "destructive" : "secondary"}
                                className="tabular-nums"
                              >
                                <Clock className="h-3 w-3" />
                                {formatElapsed(order.received_at)}
                              </Badge>
                              <Badge
                                variant={
                                  order.payment_status === "paid" ? "success" : "warning"
                                }
                                className="text-[10px]"
                              >
                                {order.payment_status === "paid" ? "Pagado" : "Pendiente pago"}
                              </Badge>
                            </div>
                          </div>

                          <ul className="space-y-1.5 border-y border-[var(--border)] py-2.5 text-sm">
                            {(order.items_summary_json ?? []).map((item, idx) => (
                              <li key={idx} className="leading-snug">
                                <span className="font-bold text-[var(--brand)] mr-1.5 tabular-nums">
                                  {item.quantity}×
                                </span>
                                <span className="font-medium">{item.name}</span>
                                {item.addons && item.addons.length > 0 && (
                                  <p className="text-xs text-[var(--muted-foreground)] pl-5">
                                    + {item.addons.map((a) => a.name).join(", ")}
                                  </p>
                                )}
                                {item.notes && (
                                  <p className="text-xs text-amber-700 dark:text-amber-400 pl-5 font-medium">
                                    Nota: {item.notes}
                                  </p>
                                )}
                              </li>
                            ))}
                          </ul>

                          {order.notes && (
                            <p className="text-xs rounded-lg bg-amber-500/10 text-amber-800 dark:text-amber-300 px-2.5 py-1.5 font-medium">
                              Observación general: {order.notes}
                            </p>
                          )}

                          <Button
                            size="sm"
                            className="w-full"
                            disabled={isPending}
                            onClick={() => advanceOrder(order, col.nextStatus)}
                          >
                            {col.status === "ready" && isLocalPickup
                              ? "Marcar entregado"
                              : col.nextLabel}
                          </Button>
                        </CardContent>
                      </Card>
                    );
                  })
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
