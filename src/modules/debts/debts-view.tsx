"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { format } from "date-fns";
import { es } from "date-fns/locale";
import {
  ArrowDownLeft,
  ArrowUpRight,
  CalendarClock,
  CheckCircle2,
  HandCoins,
  MessageCircle,
  PlusCircle,
  Search,
  Trash2,
  X,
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
import { formatUSD, formatVES, usdToVes, vesToUsd } from "@/lib/currency";
import {
  createDebtAction,
  deleteDebtAction,
  recordDebtPaymentAction,
} from "./actions";

export interface DebtRow {
  id: string;
  direction: "receivable" | "payable";
  counterpartyName: string;
  customerId: string | null;
  supplierId: string | null;
  phone: string | null;
  totalUsd: number;
  paidUsd: number;
  balanceUsd: number;
  dueDate: string | null;
  status: "open" | "partial" | "paid" | "overdue";
  notes: string | null;
  createdAt: string;
}

export interface DebtCustomerOpt {
  id: string;
  name: string;
  phone: string | null;
}

export interface DebtSupplierOpt {
  id: string;
  name: string;
  phone: string | null;
}

export interface DebtAccountOpt {
  id: string;
  name: string;
  currency: "USD" | "VES";
  currentBalance: number;
}

function isPastDue(dueDate: string | null, status: string) {
  if (!dueDate || status === "paid") return false;
  const todayIso = new Date().toISOString().slice(0, 10);
  return dueDate < todayIso;
}

function buildWhatsAppReminderUrl(
  phone: string,
  businessName: string,
  counterpartyName: string,
  balanceUsd: number,
  exchangeRate: number
) {
  const digits = phone.replace(/[^\d]/g, "");
  const normalized = digits.startsWith("0") ? `58${digits.slice(1)}` : digits;
  const msg = `Hola ${counterpartyName}, te saludamos de ${businessName}. Te recordamos tu saldo pendiente de ${formatUSD(balanceUsd)} (aprox. ${formatVES(usdToVes(balanceUsd, exchangeRate))} a tasa del día). ¡Gracias!`;
  return `https://wa.me/${normalized}?text=${encodeURIComponent(msg)}`;
}

export function DebtsView({
  businessId,
  businessName,
  branchId,
  openCashSessionId,
  exchangeRate,
  defaultDirection = "receivable",
  debts,
  customers,
  suppliers,
  accounts,
}: {
  businessId: string;
  businessName: string;
  branchId: string;
  openCashSessionId: string | null;
  exchangeRate: number;
  defaultDirection?: "receivable" | "payable";
  debts: DebtRow[];
  customers: DebtCustomerOpt[];
  suppliers: DebtSupplierOpt[];
  accounts: DebtAccountOpt[];
}) {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<"receivable" | "payable">(defaultDirection);
  const [statusFilter, setStatusFilter] = useState<"pending" | "overdue" | "paid" | "all">(
    "pending"
  );
  const [search, setSearch] = useState("");
  const [showSearch, setShowSearch] = useState(false);
  const [isPending, startTransition] = useTransition();

  // Create Debt Modal
  const [createOpen, setCreateOpen] = useState(false);
  const [newDirection, setNewDirection] = useState<"receivable" | "payable">(
    defaultDirection
  );
  const [newCounterpartyId, setNewCounterpartyId] = useState("");
  const [newCounterpartyName, setNewCounterpartyName] = useState("");
  const [newTotalUsd, setNewTotalUsd] = useState("");
  const [newInitialPaidUsd, setNewInitialPaidUsd] = useState("0");
  const [newDueDate, setNewDueDate] = useState("");
  const [newNotes, setNewNotes] = useState("");

  // Record Payment Modal
  const [payingDebt, setPayingDebt] = useState<DebtRow | null>(null);
  const [payAccountId, setPayAccountId] = useState<string>(accounts[0]?.id ?? "");
  const [payAmount, setPayAmount] = useState("");
  const [payNote, setPayNote] = useState("");

  const selectedAccount = accounts.find((a) => a.id === payAccountId) ?? null;

  const summary = useMemo(() => {
    let receivablePendingUsd = 0;
    let receivableCount = 0;
    let payablePendingUsd = 0;
    let payableCount = 0;

    for (const d of debts) {
      if (d.status === "paid" || d.balanceUsd <= 0.005) continue;
      if (d.direction === "receivable") {
        receivablePendingUsd += d.balanceUsd;
        receivableCount += 1;
      } else {
        payablePendingUsd += d.balanceUsd;
        payableCount += 1;
      }
    }

    return {
      receivablePendingUsd,
      receivableCount,
      payablePendingUsd,
      payableCount,
    };
  }, [debts]);

  const tabDebts = useMemo(
    () => debts.filter((d) => d.direction === activeTab),
    [debts, activeTab]
  );

  const overdueInTab = useMemo(
    () => tabDebts.filter((d) => isPastDue(d.dueDate, d.status)).length,
    [tabDebts]
  );

  const filteredDebts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return tabDebts.filter((d) => {
      const overdue = isPastDue(d.dueDate, d.status);
      if (statusFilter === "pending" && d.status === "paid") return false;
      if (statusFilter === "overdue" && !overdue) return false;
      if (statusFilter === "paid" && d.status !== "paid") return false;

      if (q) {
        return (
          d.counterpartyName.toLowerCase().includes(q) ||
          (d.notes ?? "").toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [tabDebts, statusFilter, search]);

  function openCreateModal(dir?: "receivable" | "payable") {
    const targetDir = dir ?? activeTab;
    setNewDirection(targetDir);
    setNewCounterpartyId("");
    setNewCounterpartyName("");
    setNewTotalUsd("");
    setNewInitialPaidUsd("0");
    setNewDueDate("");
    setNewNotes("");
    setCreateOpen(true);
  }

  function openPayModal(debt: DebtRow) {
    setPayingDebt(debt);
    const defaultAcc = accounts[0] ?? null;
    setPayAccountId(defaultAcc?.id ?? "");
    if (defaultAcc && defaultAcc.currency === "VES") {
      setPayAmount(String(Number(usdToVes(debt.balanceUsd, exchangeRate).toFixed(2))));
    } else {
      setPayAmount(String(Number(debt.balanceUsd.toFixed(2))));
    }
    setPayNote("");
  }

  function handleSelectAccountInPayModal(nextAccId: string) {
    setPayAccountId(nextAccId);
    if (!payingDebt) return;
    const acc = accounts.find((a) => a.id === nextAccId);
    if (acc?.currency === "VES") {
      setPayAmount(String(Number(usdToVes(payingDebt.balanceUsd, exchangeRate).toFixed(2))));
    } else {
      setPayAmount(String(Number(payingDebt.balanceUsd.toFixed(2))));
    }
  }

  function handleCreateDebt(e: React.FormEvent) {
    e.preventDefault();
    startTransition(async () => {
      const res = await createDebtAction({
        businessId,
        branchId,
        direction: newDirection,
        counterpartyName: newCounterpartyName,
        customerId:
          newDirection === "receivable" && newCounterpartyId ? newCounterpartyId : null,
        supplierId:
          newDirection === "payable" && newCounterpartyId ? newCounterpartyId : null,
        totalUsd: Number(newTotalUsd || 0),
        initialPaidUsd: Number(newInitialPaidUsd || 0),
        dueDate: newDueDate,
        notes: newNotes,
      });

      if (res.error) toast.error(res.error);
      else {
        toast.success(
          newDirection === "receivable"
            ? "Cuenta por cobrar registrada"
            : "Cuenta por pagar registrada"
        );
        setActiveTab(newDirection);
        setCreateOpen(false);
        router.refresh();
      }
    });
  }

  function handleRecordPayment(e: React.FormEvent) {
    e.preventDefault();
    if (!payingDebt) return;
    startTransition(async () => {
      const res = await recordDebtPaymentAction({
        businessId,
        branchId,
        debtId: payingDebt.id,
        accountId: payAccountId || null,
        cashSessionId: openCashSessionId,
        amountOriginal: Number(payAmount || 0),
        note: payNote,
      });
      if (res.error) toast.error(res.error);
      else {
        toast.success(
          res.newStatus === "paid"
            ? "Deuda saldada por completo"
            : "Abono registrado y sincronizado"
        );
        setPayingDebt(null);
        router.refresh();
      }
    });
  }

  function handleDeleteDebt(debt: DebtRow) {
    startTransition(async () => {
      const res = await deleteDebtAction({
        businessId,
        branchId,
        debtId: debt.id,
      });
      if (res.error) toast.error(res.error);
      else {
        toast.success("Registro eliminado");
        router.refresh();
      }
    });
  }

  const payEquivalentUsd = useMemo(() => {
    const num = Number(payAmount || 0);
    if (!selectedAccount || selectedAccount.currency === "USD") return num;
    return vesToUsd(num, exchangeRate);
  }, [payAmount, selectedAccount, exchangeRate]);

  return (
    <div className="max-w-4xl mx-auto space-y-4 pb-24 xl:pb-6">
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight">Deudas</h1>
          <p className="text-xs text-[var(--muted-foreground)]">
            Créditos a clientes y pagos a proveedores con abonos en USD o Bs.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setShowSearch((s) => !s)}
            className={`h-10 w-10 rounded-full border flex items-center justify-center shadow-soft cursor-pointer transition-colors ${
              showSearch || search
                ? "border-[var(--brand)] bg-[var(--brand-soft)] text-[var(--brand)]"
                : "border-[var(--border)] bg-[var(--card)] text-[var(--muted-foreground)]"
            }`}
            aria-label="Buscar deuda"
          >
            {showSearch ? <X className="h-4 w-4" /> : <Search className="h-4 w-4" />}
          </button>

          <Button
            onClick={() => openCreateModal()}
            className="hidden xl:inline-flex rounded-full bg-[#1C1B1A] hover:bg-[#2F2D2B] dark:bg-[var(--brand)] text-white"
          >
            <PlusCircle className="h-4 w-4" />
            Nueva deuda
          </Button>
        </div>
      </div>

      {showSearch && (
        <div className="relative">
          <Search className="h-4 w-4 text-[var(--muted-foreground)] absolute left-4 top-3.5" />
          <Input
            autoFocus
            placeholder="Buscar cliente, proveedor o concepto..."
            className="pl-11 rounded-full shadow-soft"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
      )}

      {/* 2 Summary Cards: Por cobrar & Por pagar */}
      <div className="grid grid-cols-2 gap-3">
        <button
          type="button"
          onClick={() => setActiveTab("receivable")}
          className={`text-left rounded-2xl sm:rounded-3xl border p-4 shadow-soft transition-all cursor-pointer ${
            activeTab === "receivable"
              ? "border-emerald-500/40 bg-[var(--card)] ring-2 ring-emerald-500/15"
              : "border-[var(--border)] bg-[var(--card)]"
          }`}
        >
          <p className="text-xs font-semibold text-[var(--muted-foreground)] flex items-center gap-1.5">
            <ArrowDownLeft className="h-3.5 w-3.5 text-emerald-600" />
            Por cobrar
          </p>
          <p className="text-2xl font-extrabold tabular-nums text-emerald-600 dark:text-emerald-400 mt-1">
            {formatUSD(summary.receivablePendingUsd)}
          </p>
          <p className="text-[11px] text-[var(--muted-foreground)] tabular-nums mt-0.5 truncate">
            {summary.receivableCount}{" "}
            {summary.receivableCount === 1 ? "pendiente" : "pendientes"} ·{" "}
            {formatVES(usdToVes(summary.receivablePendingUsd, exchangeRate))}
          </p>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("payable")}
          className={`text-left rounded-2xl sm:rounded-3xl border p-4 shadow-soft transition-all cursor-pointer ${
            activeTab === "payable"
              ? "border-red-500/40 bg-[var(--card)] ring-2 ring-red-500/15"
              : "border-[var(--border)] bg-[var(--card)]"
          }`}
        >
          <p className="text-xs font-semibold text-[var(--muted-foreground)] flex items-center gap-1.5">
            <ArrowUpRight className="h-3.5 w-3.5 text-red-600" />
            Por pagar
          </p>
          <p className="text-2xl font-extrabold tabular-nums text-red-600 dark:text-red-400 mt-1">
            {formatUSD(summary.payablePendingUsd)}
          </p>
          <p className="text-[11px] text-[var(--muted-foreground)] tabular-nums mt-0.5 truncate">
            {summary.payableCount}{" "}
            {summary.payableCount === 1 ? "pendiente" : "pendientes"} ·{" "}
            {formatVES(usdToVes(summary.payablePendingUsd, exchangeRate))}
          </p>
        </button>
      </div>

      {/* Underline Tabs: Por cobrar | Por pagar */}
      <div className="grid grid-cols-2 border-b border-[var(--border)]">
        <button
          type="button"
          onClick={() => setActiveTab("receivable")}
          className={`pb-3 text-sm font-bold transition-colors border-b-2 cursor-pointer ${
            activeTab === "receivable"
              ? "border-[var(--foreground)] text-[var(--foreground)]"
              : "border-transparent text-[var(--muted-foreground)]"
          }`}
        >
          Por cobrar
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("payable")}
          className={`pb-3 text-sm font-bold transition-colors border-b-2 cursor-pointer ${
            activeTab === "payable"
              ? "border-[var(--foreground)] text-[var(--foreground)]"
              : "border-transparent text-[var(--muted-foreground)]"
          }`}
        >
          Por pagar
        </button>
      </div>

      {/* Status Filter Pills */}
      <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
        {[
          { id: "pending", label: "Pendientes" },
          {
            id: "overdue",
            label: overdueInTab > 0 ? `Vencidas (${overdueInTab})` : "Vencidas",
          },
          { id: "paid", label: "Saldadas" },
          { id: "all", label: "Todas" },
        ].map((f) => (
          <button
            key={f.id}
            type="button"
            onClick={() => setStatusFilter(f.id as typeof statusFilter)}
            className={`h-8 px-3.5 rounded-full text-xs font-bold shrink-0 transition-colors cursor-pointer ${
              statusFilter === f.id
                ? "bg-[var(--brand)] text-white shadow-soft"
                : "bg-[var(--card)] border border-[var(--border)] text-[var(--muted-foreground)]"
            }`}
          >
            {f.label}
          </button>
        ))}
      </div>

      {/* Debts List */}
      {filteredDebts.length === 0 ? (
        <EmptyState
          icon={HandCoins}
          title={
            activeTab === "receivable"
              ? "Sin cuentas por cobrar aquí"
              : "Sin cuentas por pagar aquí"
          }
          description={
            activeTab === "receivable"
              ? "Registra ventas fiadas o créditos de clientes y cobra abonos en USD o Bolívares."
              : "Registra facturas de proveedores o gastos pendientes y controla cada abono."
          }
          action={
            <Button onClick={() => openCreateModal()} className="rounded-full">
              <PlusCircle className="h-4 w-4" />
              {activeTab === "receivable"
                ? "Registrar cuenta por cobrar"
                : "Registrar cuenta por pagar"}
            </Button>
          }
        />
      ) : (
        <div className="space-y-2.5">
          {filteredDebts.map((debt) => {
            const overdue = isPastDue(debt.dueDate, debt.status);
            const isPaid = debt.status === "paid" || debt.balanceUsd <= 0.005;
            const progressPct =
              debt.totalUsd > 0
                ? Math.min(100, Math.round((debt.paidUsd / debt.totalUsd) * 100))
                : 0;

            return (
              <Card key={debt.id} className="rounded-2xl sm:rounded-3xl shadow-soft">
                <CardContent className="p-4 space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0">
                      <span
                        className={`h-10 w-10 rounded-full flex items-center justify-center shrink-0 ${
                          isPaid
                            ? "bg-emerald-500/12 text-emerald-600"
                            : debt.direction === "receivable"
                            ? "bg-emerald-500/12 text-emerald-600 dark:text-emerald-400"
                            : "bg-red-500/12 text-red-600 dark:text-red-400"
                        }`}
                      >
                        {isPaid ? (
                          <CheckCircle2 className="h-5 w-5" />
                        ) : debt.direction === "receivable" ? (
                          <ArrowDownLeft className="h-5 w-5" />
                        ) : (
                          <ArrowUpRight className="h-5 w-5" />
                        )}
                      </span>

                      <div className="min-w-0 space-y-0.5">
                        <p className="font-bold text-sm sm:text-base truncate">
                          {debt.counterpartyName}
                        </p>
                        {debt.notes && (
                          <p className="text-xs text-[var(--muted-foreground)] line-clamp-1">
                            {debt.notes}
                          </p>
                        )}
                        <div className="flex items-center gap-2 flex-wrap pt-0.5">
                          <Badge
                            variant={
                              isPaid
                                ? "success"
                                : overdue
                                ? "destructive"
                                : debt.status === "partial"
                                ? "warning"
                                : "secondary"
                            }
                          >
                            {isPaid
                              ? "Pagada"
                              : overdue
                              ? "Vencida"
                              : debt.status === "partial"
                              ? "Abono parcial"
                              : "Pendiente"}
                          </Badge>
                          {debt.dueDate && !isPaid && (
                            <span
                              className={`text-[11px] inline-flex items-center gap-1 tabular-nums ${
                                overdue
                                  ? "text-red-600 dark:text-red-400 font-semibold"
                                  : "text-[var(--muted-foreground)]"
                              }`}
                            >
                              <CalendarClock className="h-3 w-3" />
                              Vence{" "}
                              {format(new Date(`${debt.dueDate}T12:00:00`), "dd MMM", {
                                locale: es,
                              })}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="text-right tabular-nums shrink-0">
                      <p className="text-base sm:text-lg font-extrabold">
                        {formatUSD(isPaid ? debt.totalUsd : debt.balanceUsd)}
                      </p>
                      <p className="text-[11px] text-[var(--muted-foreground)]">
                        {isPaid
                          ? "Saldado"
                          : formatVES(usdToVes(debt.balanceUsd, exchangeRate))}
                      </p>
                    </div>
                  </div>

                  {/* Partial Payment Progress */}
                  {debt.paidUsd > 0 && !isPaid && (
                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-[11px] text-[var(--muted-foreground)] tabular-nums">
                        <span>
                          Abonado: <strong className="text-[var(--foreground)]">{formatUSD(debt.paidUsd)}</strong> de {formatUSD(debt.totalUsd)}
                        </span>
                        <span className="font-bold">{progressPct}%</span>
                      </div>
                      <div className="h-1.5 rounded-full bg-[var(--muted)] overflow-hidden">
                        <div
                          className="h-full rounded-full bg-[var(--brand)]"
                          style={{ width: `${progressPct}%` }}
                        />
                      </div>
                    </div>
                  )}

                  {/* Quick Actions Row */}
                  {!isPaid && (
                    <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--border)]">
                      <div className="flex items-center gap-2">
                        {debt.direction === "receivable" && debt.phone && (
                          <a
                            href={buildWhatsAppReminderUrl(
                              debt.phone,
                              businessName,
                              debt.counterpartyName,
                              debt.balanceUsd,
                              exchangeRate
                            )}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-xs font-bold text-emerald-700 dark:text-emerald-400 hover:bg-emerald-500/15 transition-colors"
                          >
                            <MessageCircle className="h-3.5 w-3.5" />
                            Recordar
                          </a>
                        )}
                        {debt.paidUsd === 0 && (
                          <button
                            type="button"
                            disabled={isPending}
                            onClick={() => handleDeleteDebt(debt)}
                            className="h-8 w-8 rounded-full border border-[var(--border)] flex items-center justify-center text-[var(--muted-foreground)] hover:text-red-600 hover:border-red-500/30 cursor-pointer transition-colors"
                            title="Eliminar registro sin abonos"
                            aria-label="Eliminar deuda"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>

                      <Button
                        size="sm"
                        type="button"
                        onClick={() => openPayModal(debt)}
                        className={`rounded-full font-bold ${
                          debt.direction === "receivable"
                            ? "bg-emerald-600 hover:bg-emerald-700 text-white"
                            : "bg-[#1C1B1A] hover:bg-[#2F2D2B] dark:bg-[var(--brand)] text-white"
                        }`}
                      >
                        <HandCoins className="h-3.5 w-3.5" />
                        {debt.direction === "receivable"
                          ? "Registrar cobro"
                          : "Registrar pago"}
                      </Button>
                    </div>
                  )}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {/* Floating Pill CTA on Mobile & iPad */}
      <div className="xl:hidden fixed bottom-[84px] right-4 z-20 pb-[env(safe-area-inset-bottom)]">
        <Button
          size="lg"
          type="button"
          onClick={() => openCreateModal()}
          className="rounded-full bg-[#1C1B1A] hover:bg-[#2F2D2B] dark:bg-[var(--brand)] text-white shadow-float h-12 px-5 font-bold"
        >
          <PlusCircle className="h-4 w-4" />
          Nueva deuda
        </Button>
      </div>

      {/* MODAL 1: CREATE DEBT */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-w-md max-h-[92vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Registrar nueva deuda</DialogTitle>
            <DialogDescription>
              Lleva control exacto de fiados a clientes o facturas pendientes a proveedores.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleCreateDebt} className="space-y-4">
            <div className="grid grid-cols-2 rounded-full bg-[var(--muted)] p-1">
              <button
                type="button"
                onClick={() => {
                  setNewDirection("receivable");
                  setNewCounterpartyId("");
                }}
                className={`rounded-full py-1.5 text-xs font-bold cursor-pointer transition-colors ${
                  newDirection === "receivable"
                    ? "bg-emerald-600 text-white shadow-soft"
                    : "text-[var(--muted-foreground)]"
                }`}
              >
                Me deben (Cobrar)
              </button>
              <button
                type="button"
                onClick={() => {
                  setNewDirection("payable");
                  setNewCounterpartyId("");
                }}
                className={`rounded-full py-1.5 text-xs font-bold cursor-pointer transition-colors ${
                  newDirection === "payable"
                    ? "bg-red-700 text-white shadow-soft"
                    : "text-[var(--muted-foreground)]"
                }`}
              >
                Debo (Pagar)
              </button>
            </div>

            {newDirection === "receivable" && customers.length > 0 && (
              <div className="space-y-1.5">
                <Label>Vincular cliente existente (opcional)</Label>
                <SelectNative
                  value={newCounterpartyId}
                  onChange={(e) => {
                    const id = e.target.value;
                    setNewCounterpartyId(id);
                    const found = customers.find((c) => c.id === id);
                    if (found) setNewCounterpartyName(found.name);
                  }}
                >
                  <option value="">Escribir nombre manualmente...</option>
                  {customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} {c.phone ? `(${c.phone})` : ""}
                    </option>
                  ))}
                </SelectNative>
              </div>
            )}

            {newDirection === "payable" && suppliers.length > 0 && (
              <div className="space-y-1.5">
                <Label>Vincular proveedor existente (opcional)</Label>
                <SelectNative
                  value={newCounterpartyId}
                  onChange={(e) => {
                    const id = e.target.value;
                    setNewCounterpartyId(id);
                    const found = suppliers.find((s) => s.id === id);
                    if (found) setNewCounterpartyName(found.name);
                  }}
                >
                  <option value="">Escribir nombre manualmente...</option>
                  {suppliers.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </SelectNative>
              </div>
            )}

            <div className="space-y-1.5">
              <Label>
                {newDirection === "receivable"
                  ? "Nombre del cliente *"
                  : "Nombre del proveedor / acreedor *"}
              </Label>
              <Input
                required
                placeholder={
                  newDirection === "receivable"
                    ? "Ej. Abasto El Sol / María Pérez"
                    : "Ej. Distribuidora Coposa"
                }
                value={newCounterpartyName}
                onChange={(e) => setNewCounterpartyName(e.target.value)}
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>Monto total ($) *</Label>
                <Input
                  type="number"
                  step="0.01"
                  min="0.01"
                  required
                  className="tabular-nums font-bold"
                  placeholder="0.00"
                  value={newTotalUsd}
                  onChange={(e) => setNewTotalUsd(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Abono inicial ($)</Label>
                <Input
                  type="number"
                  step="0.01"
                  min="0"
                  className="tabular-nums"
                  value={newInitialPaidUsd}
                  onChange={(e) => setNewInitialPaidUsd(e.target.value)}
                />
              </div>
            </div>

            {Number(newTotalUsd || 0) > 0 && (
              <div className="rounded-2xl bg-[var(--brand-soft)] px-3.5 py-2 text-xs tabular-nums flex items-center justify-between">
                <span className="text-[var(--muted-foreground)]">
                  Equiv. BCV: {formatVES(usdToVes(Number(newTotalUsd), exchangeRate))}
                </span>
                <span className="font-bold text-[var(--brand-ink)]">
                  Resta:{" "}
                  {formatUSD(
                    Math.max(
                      Number(newTotalUsd || 0) - Number(newInitialPaidUsd || 0),
                      0
                    )
                  )}
                </span>
              </div>
            )}

            <div className="space-y-1.5">
              <Label>Fecha de vencimiento (opcional)</Label>
              <Input
                type="date"
                value={newDueDate}
                onChange={(e) => setNewDueDate(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <Label>Concepto / Nota</Label>
              <Input
                placeholder="Ej. 4 combos hot dog 40u a 7 días"
                value={newNotes}
                onChange={(e) => setNewNotes(e.target.value)}
              />
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <Button
                type="button"
                variant="outline"
                onClick={() => setCreateOpen(false)}
              >
                Cancelar
              </Button>
              <Button type="submit" disabled={isPending}>
                {isPending ? "Guardando..." : "Guardar deuda"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* MODAL 2: RECORD PAYMENT / ABONO */}
      <Dialog
        open={Boolean(payingDebt)}
        onOpenChange={(open) => {
          if (!open) setPayingDebt(null);
        }}
      >
        <DialogContent className="max-w-md">
          {payingDebt && (
            <>
              <DialogHeader>
                <DialogTitle>
                  {payingDebt.direction === "receivable"
                    ? "Registrar cobro"
                    : "Registrar pago"}
                </DialogTitle>
                <DialogDescription>
                  {payingDebt.counterpartyName} · Saldo pendiente:{" "}
                  <strong>{formatUSD(payingDebt.balanceUsd)}</strong> (
                  {formatVES(usdToVes(payingDebt.balanceUsd, exchangeRate))})
                </DialogDescription>
              </DialogHeader>

              <form onSubmit={handleRecordPayment} className="space-y-4">
                <div className="space-y-1.5">
                  <Label>
                    {payingDebt.direction === "receivable"
                      ? "Cuenta donde ingresa el dinero"
                      : "Cuenta desde donde pagas"}
                  </Label>
                  <SelectNative
                    value={payAccountId}
                    onChange={(e) => handleSelectAccountInPayModal(e.target.value)}
                  >
                    {accounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name} ({a.currency})
                      </option>
                    ))}
                    <option value="">Solo descontar deuda (sin mover caja/banco)</option>
                  </SelectNative>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <Label>
                      Monto del abono ({selectedAccount?.currency ?? "USD"}) *
                    </Label>
                    <button
                      type="button"
                      onClick={() =>
                        handleSelectAccountInPayModal(payAccountId)
                      }
                      className="text-[11px] font-bold text-[var(--brand)] hover:underline cursor-pointer"
                    >
                      Saldar completo
                    </button>
                  </div>
                  <Input
                    type="number"
                    step="0.01"
                    min="0.01"
                    required
                    className="tabular-nums font-extrabold text-base"
                    value={payAmount}
                    onChange={(e) => setPayAmount(e.target.value)}
                  />
                </div>

                {Number(payAmount || 0) > 0 && (
                  <div className="rounded-2xl bg-[var(--brand-soft)] px-3.5 py-2.5 text-xs tabular-nums flex items-center justify-between">
                    <span>Se acredita a la deuda:</span>
                    <strong className="text-[var(--brand-ink)]">
                      {formatUSD(payEquivalentUsd)}
                      {selectedAccount?.currency === "VES" &&
                        ` (tasa ${exchangeRate.toFixed(2)})`}
                    </strong>
                  </div>
                )}

                <div className="space-y-1.5">
                  <Label>Referencia / Nota (opcional)</Label>
                  <Input
                    placeholder="Ej. Pago Móvil ref #8841"
                    value={payNote}
                    onChange={(e) => setPayNote(e.target.value)}
                  />
                </div>

                <div className="flex justify-end gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setPayingDebt(null)}
                  >
                    Cancelar
                  </Button>
                  <Button
                    type="submit"
                    disabled={isPending}
                    className={
                      payingDebt.direction === "receivable"
                        ? "bg-emerald-600 hover:bg-emerald-700 text-white"
                        : ""
                    }
                  >
                    {isPending ? "Aplicando..." : "Confirmar abono"}
                  </Button>
                </div>
              </form>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
