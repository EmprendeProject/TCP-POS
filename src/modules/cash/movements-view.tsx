"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { toast } from "sonner";
import { format } from "date-fns";
import { es } from "date-fns/locale";
import {
  Banknote,
  ArrowUpRight,
  ArrowDownLeft,
  PlusCircle,
  MinusCircle,
  Search,
  ChevronRight,
  Calendar,
  TrendingUp,
  TrendingDown,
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
import { formatUSD, formatVES, usdToVes } from "@/lib/currency";
import { recordFinancialMovementAction } from "@/modules/cash/actions";

export interface BalanceEntryItem {
  id: string;
  kind: "income" | "expense";
  source: "sale" | "movement";
  title: string;
  subtitle: string;
  paymentLabel: string;
  statusLabel: string;
  affectsPnl: boolean;
  currency: "USD" | "VES";
  amountOriginal: number;
  amountUsd: number;
  amountVes: number;
  occurredAt: string;
  saleId?: string;
}

export interface FinCategoryOpt {
  id: string;
  code: string;
  name: string;
  movement_kind: string;
  affects_pnl: boolean;
}

export interface FinAccountOpt {
  id: string;
  name: string;
  currency: "USD" | "VES";
}

export function MovementsView({
  businessId,
  branchId,
  openCashSessionId,
  exchangeRate,
  range,
  rangeLabel,
  entries,
  categories,
  accounts,
}: {
  businessId: string;
  branchId: string;
  openCashSessionId: string | null;
  exchangeRate: number;
  range: string;
  rangeLabel: string;
  entries: BalanceEntryItem[];
  categories: FinCategoryOpt[];
  accounts: FinAccountOpt[];
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [activeTab, setActiveTab] = useState<"income" | "expense">("income");
  const [search, setSearch] = useState("");
  const [showSearch, setShowSearch] = useState(false);

  // Quick Expense / Movement Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [movementType, setMovementType] = useState<
    "expense" | "income" | "capital_in" | "owner_draw"
  >("expense");
  const [accountId, setAccountId] = useState(accounts[0]?.id ?? "");
  const [categoryId, setCategoryId] = useState(
    categories.find((c) => c.movement_kind === "operating_expense")?.id ??
      categories[0]?.id ??
      ""
  );
  const [expenseType, setExpenseType] = useState<"fixed" | "variable" | "operating">("operating");
  const [amountOriginal, setAmountOriginal] = useState("");
  const [description, setDescription] = useState("");
  const [isPending, startTransition] = useTransition();

  const selectedAcc = accounts.find((a) => a.id === accountId);

  const totals = useMemo(() => {
    let incomeUsd = 0;
    let expenseUsd = 0;
    for (const e of entries) {
      if (!e.affectsPnl) continue;
      if (e.kind === "income") incomeUsd += e.amountUsd;
      else expenseUsd += e.amountUsd;
    }
    return {
      incomeUsd,
      expenseUsd,
      balanceUsd: incomeUsd - expenseUsd,
    };
  }, [entries]);

  const filtered = useMemo(() => {
    return entries.filter((e) => {
      if (e.kind !== activeTab) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        return (
          e.title.toLowerCase().includes(q) ||
          e.subtitle.toLowerCase().includes(q) ||
          e.paymentLabel.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [entries, activeTab, search]);

  function changeRange(nextRange: string) {
    const params = new URLSearchParams(searchParams.toString());
    params.set("range", nextRange);
    router.push(`/finance/movements?${params.toString()}`);
  }

  function openExpenseModal() {
    setMovementType("expense");
    setCategoryId(
      categories.find((c) => c.movement_kind === "operating_expense")?.id ??
        categories[0]?.id ??
        ""
    );
    setModalOpen(true);
  }

  function handleSave(e: React.FormEvent) {
    e.preventDefault();
    startTransition(async () => {
      const res = await recordFinancialMovementAction({
        businessId,
        branchId,
        accountId,
        categoryId,
        cashSessionId: openCashSessionId,
        movementType,
        amountOriginal: Number(amountOriginal),
        description,
        expenseType,
      });
      if (res.error) toast.error(res.error);
      else {
        toast.success(
          movementType === "expense"
            ? "Gasto registrado correctamente"
            : "Movimiento registrado correctamente"
        );
        setAmountOriginal("");
        setDescription("");
        setModalOpen(false);
        router.refresh();
      }
    });
  }

  return (
    <div className="max-w-4xl mx-auto space-y-5 pb-20 xl:pb-6">
      {/* Top Bar: Period Selector & Search Toggle */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight">Balance</h1>
          <div className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--card)] px-3 py-1 text-xs font-semibold shadow-soft">
            <Calendar className="h-3.5 w-3.5 text-[var(--brand)]" />
            <select
              aria-label="Seleccionar período"
              value={range}
              onChange={(e) => changeRange(e.target.value)}
              className="bg-transparent focus:outline-none cursor-pointer"
            >
              <option value="today">Hoy</option>
              <option value="7d">Últimos 7 días</option>
              <option value="month">{rangeLabel}</option>
              <option value="all">Todo el historial</option>
            </select>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setShowSearch((s) => !s)}
          className="h-10 w-10 rounded-full border border-[var(--border)] bg-[var(--card)] flex items-center justify-center shadow-soft cursor-pointer"
          aria-label="Buscar movimientos"
        >
          <Search className="h-4 w-4 text-[var(--muted-foreground)]" />
        </button>
      </div>

      {showSearch && (
        <div className="relative">
          <Search className="h-4 w-4 text-[var(--muted-foreground)] absolute left-4 top-3.5" />
          <Input
            autoFocus
            placeholder="Buscar producto vendido, gasto o método de pago..."
            className="pl-11 rounded-full shadow-soft"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
      )}

      {/* Balance Summary Card (Exact Treinta-inspired hierarchy) */}
      <Card className="rounded-3xl shadow-soft">
        <CardContent className="p-5 space-y-4">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-sm font-medium text-[var(--muted-foreground)]">
              Balance
            </span>
            <div className="text-right tabular-nums">
              <p
                className={`text-2xl font-extrabold ${
                  totals.balanceUsd >= 0
                    ? "text-emerald-600 dark:text-emerald-400"
                    : "text-red-600 dark:text-red-400"
                }`}
              >
                {formatUSD(totals.balanceUsd)}
              </p>
              <p className="text-[11px] text-[var(--muted-foreground)]">
                {formatVES(usdToVes(totals.balanceUsd, exchangeRate))}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4 pt-3 border-t border-[var(--border)] tabular-nums">
            <div className="space-y-0.5">
              <p className="text-xs text-[var(--muted-foreground)] flex items-center gap-1">
                <TrendingUp className="h-3.5 w-3.5 text-emerald-600" />
                Ingresos
              </p>
              <p className="text-lg font-extrabold">{formatUSD(totals.incomeUsd)}</p>
            </div>
            <div className="space-y-0.5 border-l border-[var(--border)] pl-4">
              <p className="text-xs text-[var(--muted-foreground)] flex items-center gap-1">
                <TrendingDown className="h-3.5 w-3.5 text-red-600" />
                Egresos
              </p>
              <p className="text-lg font-extrabold">{formatUSD(totals.expenseUsd)}</p>
            </div>
          </div>

          <div className="flex items-center justify-between pt-2 border-t border-[var(--border)] text-xs font-semibold">
            <Link
              href="/finance"
              className="underline underline-offset-2 text-[var(--foreground)] hover:text-[var(--brand)]"
            >
              Ver Estado de Resultados (P&amp;L)
            </Link>
            <Link
              href="/finance/accounts"
              className="inline-flex items-center gap-0.5 text-[var(--brand)] hover:underline"
            >
              Caja y Bancos
              <ChevronRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </CardContent>
      </Card>

      {/* Clean Underline Tabs: Ingresos | Egresos */}
      <div className="grid grid-cols-2 border-b border-[var(--border)]">
        <button
          type="button"
          onClick={() => setActiveTab("income")}
          className={`pb-3 text-sm font-bold transition-colors border-b-2 cursor-pointer ${
            activeTab === "income"
              ? "border-[var(--foreground)] text-[var(--foreground)]"
              : "border-transparent text-[var(--muted-foreground)]"
          }`}
        >
          Ingresos
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("expense")}
          className={`pb-3 text-sm font-bold transition-colors border-b-2 cursor-pointer ${
            activeTab === "expense"
              ? "border-[var(--foreground)] text-[var(--foreground)]"
              : "border-transparent text-[var(--muted-foreground)]"
          }`}
        >
          Egresos
        </button>
      </div>

      {/* Desktop Inline CTAs (on mobile/iPad they float right above the Bottom Nav) */}
      <div className="hidden xl:flex items-center justify-end gap-2.5">
        <Button variant="success" asChild>
          <Link href="/pos">
            <PlusCircle className="h-4 w-4" />
            Nueva venta
          </Link>
        </Button>
        <Button variant="destructive" onClick={openExpenseModal}>
          <MinusCircle className="h-4 w-4" />
          Nuevo gasto
        </Button>
      </div>

      {/* Transactions List */}
      {filtered.length === 0 ? (
        <EmptyState
          icon={activeTab === "income" ? ArrowDownLeft : ArrowUpRight}
          title={
            activeTab === "income"
              ? "Sin ingresos en este período"
              : "Sin egresos en este período"
          }
          description={
            activeTab === "income"
              ? "Pulsa 'Nueva venta' para registrar tu primera venta desde el POS."
              : "Pulsa 'Nuevo gasto' para registrar egresos operativos, compras o pagos."
          }
        />
      ) : (
        <Card className="rounded-3xl overflow-hidden divide-y divide-[var(--border)]">
          {filtered.map((item) => (
            <div
              key={item.id}
              onClick={() => {
                if (item.source === "sale") router.push("/orders");
              }}
              className={`px-4 sm:px-5 py-3.5 flex items-center justify-between gap-3 transition-colors ${
                item.source === "sale"
                  ? "hover:bg-[var(--brand-soft)]/40 cursor-pointer"
                  : ""
              }`}
            >
              <div className="flex items-center gap-3 min-w-0">
                <span
                  className={`h-10 w-10 rounded-full flex items-center justify-center shrink-0 ${
                    item.kind === "income"
                      ? "bg-emerald-500/12 text-emerald-600 dark:text-emerald-400"
                      : "bg-red-500/12 text-red-600 dark:text-red-400"
                  }`}
                >
                  <Banknote className="h-5 w-5" />
                </span>
                <div className="min-w-0">
                  <p className="font-bold text-sm truncate">{item.title}</p>
                  <p className="text-xs text-[var(--muted-foreground)] truncate mt-0.5 tabular-nums">
                    {item.paymentLabel} ·{" "}
                    {format(new Date(item.occurredAt), "dd 'de' MMM - hh:mm a", {
                      locale: es,
                    })}
                  </p>
                  {!item.affectsPnl && (
                    <Badge variant="outline" className="text-[10px] mt-1">
                      No afecta P&amp;L
                    </Badge>
                  )}
                </div>
              </div>

              <div className="text-right tabular-nums shrink-0">
                <p className="font-extrabold text-sm sm:text-base">
                  {formatUSD(item.amountUsd)}
                </p>
                <p
                  className={`text-xs font-semibold ${
                    item.kind === "income"
                      ? "text-emerald-600 dark:text-emerald-400"
                      : "text-red-600 dark:text-red-400"
                  }`}
                >
                  {item.statusLabel}
                </p>
              </div>
            </div>
          ))}
        </Card>
      )}

      {/* Floating Dual Pill CTAs on Phone & iPad (Exact Screenshot #3!) */}
      <div className="xl:hidden fixed bottom-[84px] inset-x-3 z-20 pointer-events-none flex justify-center pb-[env(safe-area-inset-bottom)]">
        <div className="pointer-events-auto w-full max-w-md grid grid-cols-2 gap-2.5">
          <Button
            size="lg"
            asChild
            className="rounded-full bg-emerald-600 hover:bg-emerald-700 text-white shadow-float h-12 font-bold"
          >
            <Link href="/pos">
              <PlusCircle className="h-4 w-4" />
              Nueva venta
            </Link>
          </Button>
          <Button
            size="lg"
            type="button"
            onClick={openExpenseModal}
            className="rounded-full bg-red-800 hover:bg-red-900 text-white shadow-float h-12 font-bold"
          >
            <MinusCircle className="h-4 w-4" />
            Nuevo gasto
          </Button>
        </div>
      </div>

      {/* Quick Expense / Movement Bottom Sheet */}
      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Registrar Gasto / Movimiento</DialogTitle>
            <DialogDescription>
              Actualiza el saldo de tu cuenta y refleja el resultado real en tu Balance.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSave} className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>Tipo</Label>
                <SelectNative
                  value={movementType}
                  onChange={(e) =>
                    setMovementType(e.target.value as typeof movementType)
                  }
                >
                  <option value="expense">Gasto / Egreso</option>
                  <option value="income">Ingreso adicional</option>
                  <option value="capital_in">Aporte capital (No P&amp;L)</option>
                  <option value="owner_draw">Retiro socios (No P&amp;L)</option>
                </SelectNative>
              </div>
              <div className="space-y-1.5">
                <Label>Cuenta</Label>
                <SelectNative
                  value={accountId}
                  onChange={(e) => setAccountId(e.target.value)}
                >
                  {accounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name} ({a.currency})
                    </option>
                  ))}
                </SelectNative>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>Categoría</Label>
                <SelectNative
                  value={categoryId}
                  onChange={(e) => setCategoryId(e.target.value)}
                >
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </SelectNative>
              </div>
              {movementType === "expense" && (
                <div className="space-y-1.5">
                  <Label>Clasificación</Label>
                  <SelectNative
                    value={expenseType}
                    onChange={(e) =>
                      setExpenseType(e.target.value as typeof expenseType)
                    }
                  >
                    <option value="operating">Operativo</option>
                    <option value="fixed">Fijo</option>
                    <option value="variable">Variable</option>
                  </SelectNative>
                </div>
              )}
            </div>

            <div className="space-y-1.5">
              <Label>Monto ({selectedAcc?.currency ?? "USD"})</Label>
              <Input
                type="number"
                step="0.01"
                min="0.01"
                required
                className="tabular-nums font-bold"
                value={amountOriginal}
                onChange={(e) => setAmountOriginal(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <Label>Descripción</Label>
              <Input
                required
                placeholder="Ej. Compra mercancía / Alquiler / Bolsas"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </div>

            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setModalOpen(false)}
              >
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
