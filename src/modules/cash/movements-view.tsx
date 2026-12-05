"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { format } from "date-fns";
import { es } from "date-fns/locale";
import { ArrowDownLeft, ArrowUpRight, Plus, ArrowLeftRight } from "lucide-react";
import { Card } from "@/components/ui/card";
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
import { formatUSD, formatVES } from "@/lib/currency";
import { recordFinancialMovementAction } from "@/modules/cash/actions";

export interface FinMovementItem {
  id: string;
  movement_type: string;
  affects_pnl: boolean;
  currency: "USD" | "VES";
  amount_original: number;
  amount_usd: number;
  amount_ves: number;
  exchange_rate_used: number;
  description: string;
  occurred_at: string;
  account?: { name: string } | null;
  category?: { name: string; movement_kind: string } | null;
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
  movements,
  categories,
  accounts,
}: {
  businessId: string;
  branchId: string;
  openCashSessionId: string | null;
  movements: FinMovementItem[];
  categories: FinCategoryOpt[];
  accounts: FinAccountOpt[];
}) {
  const router = useRouter();
  const [modalOpen, setModalOpen] = useState(false);
  const [movementType, setMovementType] = useState<
    "expense" | "income" | "capital_in" | "owner_draw"
  >("expense");
  const [accountId, setAccountId] = useState(accounts[0]?.id ?? "");
  const [categoryId, setCategoryId] = useState(
    categories.find((c) => c.movement_kind === "operating_expense")?.id ?? categories[0]?.id ?? ""
  );
  const [expenseType, setExpenseType] = useState<"fixed" | "variable" | "operating">("operating");
  const [amountOriginal, setAmountOriginal] = useState("");
  const [description, setDescription] = useState("");
  const [isPending, startTransition] = useTransition();

  const selectedAcc = accounts.find((a) => a.id === accountId);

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
        toast.success("Movimiento financiero registrado");
        setAmountOriginal("");
        setDescription("");
        setModalOpen(false);
        router.refresh();
      }
    });
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Ingresos y Gastos</h1>
          <p className="text-sm text-[var(--muted-foreground)]">
            Libro de movimientos económicos diferenciando resultados operativos (P&amp;L) de transferencias, aportes y retiros.
          </p>
        </div>
        <Button onClick={() => setModalOpen(true)}>
          <Plus className="h-4 w-4" />
          Registrar movimiento
        </Button>
      </div>

      {movements.length === 0 ? (
        <EmptyState
          icon={ArrowLeftRight}
          title="Sin movimientos financieros registrados"
          description="Las ventas POS, compras, gastos operativos, aportes de capital y transferencias aparecerán aquí."
          action={
            <Button onClick={() => setModalOpen(true)}>
              <Plus className="h-4 w-4" />
              Registrar primer gasto o ingreso
            </Button>
          }
        />
      ) : (
        <Card className="rounded-3xl overflow-hidden divide-y divide-[var(--border)]">
          {movements.map((m) => {
            const isIn = ["income", "transfer_in", "capital_in"].includes(
              m.movement_type
            );
            return (
              <div
                key={m.id}
                className="px-4 sm:px-5 py-4 flex items-center justify-between gap-3 hover:bg-[var(--brand-soft)]/35 transition-colors"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className={`h-10 w-10 rounded-full flex items-center justify-center shrink-0 ${
                      isIn
                        ? "bg-emerald-500/12 text-emerald-600 dark:text-emerald-400"
                        : "bg-red-500/12 text-red-600 dark:text-red-400"
                    }`}
                  >
                    {isIn ? (
                      <ArrowDownLeft className="h-4 w-4" />
                    ) : (
                      <ArrowUpRight className="h-4 w-4" />
                    )}
                  </div>
                  <div className="min-w-0 space-y-0.5">
                    <p className="font-bold text-sm truncate">{m.description}</p>
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--muted-foreground)]">
                      <span className="tabular-nums">
                        {format(new Date(m.occurred_at), "dd MMM · HH:mm", { locale: es })}
                      </span>
                      <span>· {m.account?.name ?? "Cuenta"}</span>
                      <Badge variant="brand" className="text-[10px]">
                        {m.category?.name ?? m.movement_type}
                      </Badge>
                      {!m.affects_pnl && (
                        <Badge variant="outline" className="text-[10px]">
                          No P&amp;L
                        </Badge>
                      )}
                    </div>
                  </div>
                </div>

                <div className="text-right tabular-nums shrink-0">
                  <p
                    className={`font-bold text-sm sm:text-base ${
                      isIn
                        ? "text-emerald-600 dark:text-emerald-400"
                        : "text-red-600 dark:text-red-400"
                    }`}
                  >
                    {isIn ? "+" : "-"}
                    {formatUSD(m.amount_usd)}
                  </p>
                  {m.currency === "VES" && (
                    <p className="text-[11px] text-[var(--muted-foreground)]">
                      {formatVES(m.amount_original)}
                    </p>
                  )}
                </div>
              </div>
            );
          })}
        </Card>
      )}

      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Registrar Movimiento Económico</DialogTitle>
            <DialogDescription>
              Aportes de capital y retiros de socios se registran automáticamente fuera del Estado de Resultados (P&amp;L).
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
                  <option value="capital_in">Aporte de capital (No P&amp;L)</option>
                  <option value="owner_draw">Retiro de socios (No P&amp;L)</option>
                </SelectNative>
              </div>
              <div className="space-y-1.5">
                <Label>Cuenta</Label>
                <SelectNative value={accountId} onChange={(e) => setAccountId(e.target.value)}>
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
                <SelectNative value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </SelectNative>
              </div>
              {movementType === "expense" && (
                <div className="space-y-1.5">
                  <Label>Clasificación gasto</Label>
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
                className="tabular-nums font-semibold"
                value={amountOriginal}
                onChange={(e) => setAmountOriginal(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <Label>Descripción</Label>
              <Input
                required
                placeholder="Ej. Pago de gas / Hielo / Alquiler mensual"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </div>

            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={() => setModalOpen(false)}>
                Cancelar
              </Button>
              <Button type="submit" disabled={isPending}>
                Guardar movimiento
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
