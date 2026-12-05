"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { format } from "date-fns";
import { es } from "date-fns/locale";
import { ArrowDownLeft, ArrowUpRight, Plus, ArrowLeftRight } from "lucide-react";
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
        <Card>
          <CardContent className="p-0">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-[var(--border)] text-left text-xs text-[var(--muted-foreground)]">
                    <th className="p-3.5 font-medium">Fecha</th>
                    <th className="p-3.5 font-medium">Descripción</th>
                    <th className="p-3.5 font-medium">Categoría / P&amp;L</th>
                    <th className="p-3.5 font-medium">Cuenta</th>
                    <th className="p-3.5 font-medium text-right">Monto Orig.</th>
                    <th className="p-3.5 font-medium text-right">Equiv. USD</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)]">
                  {movements.map((m) => {
                    const isIn = ["income", "transfer_in", "capital_in"].includes(
                      m.movement_type
                    );
                    return (
                      <tr key={m.id} className="hover:bg-[var(--muted)]/40">
                        <td className="p-3.5 text-xs text-[var(--muted-foreground)] whitespace-nowrap tabular-nums">
                          {format(new Date(m.occurred_at), "dd MMM HH:mm", { locale: es })}
                        </td>
                        <td className="p-3.5">
                          <div className="flex items-center gap-2">
                            {isIn ? (
                              <ArrowDownLeft className="h-4 w-4 text-emerald-600 shrink-0" />
                            ) : (
                              <ArrowUpRight className="h-4 w-4 text-red-600 shrink-0" />
                            )}
                            <span className="font-medium">{m.description}</span>
                          </div>
                        </td>
                        <td className="p-3.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Badge variant="secondary">
                              {m.category?.name ?? m.movement_type}
                            </Badge>
                            {!m.affects_pnl && (
                              <Badge variant="outline" className="text-[10px]">
                                No afecta P&amp;L
                              </Badge>
                            )}
                          </div>
                        </td>
                        <td className="p-3.5 text-xs text-[var(--muted-foreground)]">
                          {m.account?.name ?? "—"}
                        </td>
                        <td className="p-3.5 text-right tabular-nums text-xs">
                          {m.currency === "USD"
                            ? formatUSD(m.amount_original)
                            : formatVES(m.amount_original)}
                        </td>
                        <td
                          className={`p-3.5 text-right font-semibold tabular-nums ${
                            isIn
                              ? "text-emerald-600 dark:text-emerald-400"
                              : "text-red-600 dark:text-red-400"
                          }`}
                        >
                          {isIn ? "+" : "-"}
                          {formatUSD(m.amount_usd)}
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
