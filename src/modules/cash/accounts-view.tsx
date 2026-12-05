"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { format } from "date-fns";
import { es } from "date-fns/locale";
import {
  Landmark,
  ArrowLeftRight,
  LockOpen,
  Lock,
  Plus,
  Wallet,
  CheckCircle2,
  AlertTriangle,
} from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Label, SelectNative } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { formatUSD, formatVES, vesToUsd } from "@/lib/currency";
import type { CashSession } from "@/types/domain";
import {
  closeCashSessionAction,
  createFinancialAccountAction,
  openCashSessionAction,
  transferAccountsAction,
} from "./actions";

export interface FinancialAccountRow {
  id: string;
  name: string;
  account_type: string;
  currency: "USD" | "VES";
  current_balance: number;
  bank_name: string | null;
  account_identifier: string | null;
}

export interface CashRegisterRow {
  id: string;
  name: string;
}

export function AccountsView({
  businessId,
  branchId,
  exchangeRate,
  accounts,
  registers,
  openSession,
  recentSessions,
}: {
  businessId: string;
  branchId: string;
  exchangeRate: number;
  accounts: FinancialAccountRow[];
  registers: CashRegisterRow[];
  openSession: CashSession | null;
  recentSessions: CashSession[];
}) {
  const router = useRouter();
  const [openModal, setOpenModal] = useState(false);
  const [closeModal, setCloseModal] = useState(false);
  const [transferModal, setTransferModal] = useState(false);
  const [accountModal, setAccountModal] = useState(false);
  const [isPending, startTransition] = useTransition();

  // Open session
  const [registerId, setRegisterId] = useState(registers[0]?.id ?? "");
  const [openingUsd, setOpeningUsd] = useState("0");
  const [openingVes, setOpeningVes] = useState("0");
  const [openNotes, setOpenNotes] = useState("");

  // Close session
  const [countedUsd, setCountedUsd] = useState("0");
  const [countedVes, setCountedVes] = useState("0");
  const [closeNotes, setCloseNotes] = useState("");

  // Transfer
  const [fromAcc, setFromAcc] = useState(accounts[0]?.id ?? "");
  const [toAcc, setToAcc] = useState(accounts[1]?.id ?? accounts[0]?.id ?? "");
  const [transferAmount, setTransferAmount] = useState("10");
  const [transferNotes, setTransferNotes] = useState("");

  // New account
  const [accName, setAccName] = useState("");
  const [accType, setAccType] = useState<
    "cash_usd" | "cash_ves" | "bank_ves" | "pago_movil" | "zelle" | "binance" | "pos_terminal" | "other"
  >("bank_ves");
  const [accCurrency, setAccCurrency] = useState<"USD" | "VES">("VES");
  const [bankName, setBankName] = useState("");
  const [accIdentifier, setAccIdentifier] = useState("");
  const [initialBal, setInitialBal] = useState("0");

  const totalUsdLiquidity = accounts.reduce((sum, a) => {
    const bal = Number(a.current_balance);
    return sum + (a.currency === "USD" ? bal : vesToUsd(bal, exchangeRate));
  }, 0);

  const cashOnlyUsd = accounts
    .filter((a) => a.account_type === "cash_usd" || a.account_type === "cash_ves")
    .reduce((sum, a) => {
      const bal = Number(a.current_balance);
      return sum + (a.currency === "USD" ? bal : vesToUsd(bal, exchangeRate));
    }, 0);

  function handleOpenSession(e: React.FormEvent) {
    e.preventDefault();
    startTransition(async () => {
      const res = await openCashSessionAction({
        businessId,
        branchId,
        cashRegisterId: registerId,
        openingUsd: Number(openingUsd),
        openingVes: Number(openingVes),
        notes: openNotes,
      });
      if (res.error) toast.error(res.error);
      else {
        toast.success("Caja abierta correctamente. Lista para vender en POS.");
        setOpenModal(false);
        router.refresh();
      }
    });
  }

  function handleCloseSession(e: React.FormEvent) {
    e.preventDefault();
    if (!openSession) return;
    startTransition(async () => {
      const res = await closeCashSessionAction({
        sessionId: openSession.id,
        countedUsd: Number(countedUsd),
        countedVes: Number(countedVes),
        notes: closeNotes,
      });
      if (res.error) toast.error(res.error);
      else {
        const r = res.result as { difference_usd?: number; difference_ves?: number };
        toast.success(
          `Caja cerrada. Diferencia: ${formatUSD(r?.difference_usd ?? 0)} / ${formatVES(r?.difference_ves ?? 0)}`
        );
        setCloseModal(false);
        router.refresh();
      }
    });
  }

  function handleTransfer(e: React.FormEvent) {
    e.preventDefault();
    startTransition(async () => {
      const res = await transferAccountsAction({
        businessId,
        branchId,
        fromAccountId: fromAcc,
        toAccountId: toAcc,
        amountFrom: Number(transferAmount),
        notes: transferNotes,
      });
      if (res.error) toast.error(res.error);
      else {
        toast.success("Transferencia interna completada (sin alterar ganancias P&L)");
        setTransferModal(false);
        router.refresh();
      }
    });
  }

  function handleCreateAccount(e: React.FormEvent) {
    e.preventDefault();
    startTransition(async () => {
      const res = await createFinancialAccountAction({
        businessId,
        branchId,
        name: accName,
        accountType: accType,
        currency: accCurrency,
        bankName,
        accountIdentifier: accIdentifier,
        initialBalance: Number(initialBal),
      });
      if (res.error) toast.error(res.error);
      else {
        toast.success("Cuenta creada");
        setAccName("");
        setAccountModal(false);
        router.refresh();
      }
    });
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Caja y Bancos</h1>
          <p className="text-sm text-[var(--muted-foreground)]">
            Apertura, cierre y arqueo multimoneda, saldos bancarios VE/USD y transferencias internas.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="soft" size="sm" onClick={() => setTransferModal(true)}>
            <ArrowLeftRight className="h-4 w-4" />
            Transferir
          </Button>
          <Button variant="soft" size="sm" onClick={() => setAccountModal(true)}>
            <Plus className="h-4 w-4" />
            Nueva cuenta
          </Button>
          {openSession ? (
            <Button variant="destructive" size="sm" onClick={() => setCloseModal(true)}>
              <Lock className="h-4 w-4" />
              Cerrar y arquear caja
            </Button>
          ) : (
            <Button size="sm" onClick={() => setOpenModal(true)}>
              <LockOpen className="h-4 w-4" />
              Abrir caja
            </Button>
          )}
        </div>
      </div>

      {/* Active Cash Session Banner */}
      <Card
        className={
          openSession
            ? "border-emerald-500/40 bg-emerald-500/[0.04]"
            : "border-amber-500/40 bg-amber-500/[0.04]"
        }
      >
        <CardContent className="p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              {openSession ? (
                <Badge variant="success">
                  <CheckCircle2 className="h-3 w-3" /> Sesión de caja abierta
                </Badge>
              ) : (
                <Badge variant="warning">
                  <AlertTriangle className="h-3 w-3" /> Caja cerrada
                </Badge>
              )}
              {openSession && (
                <span className="text-xs text-[var(--muted-foreground)] tabular-nums">
                  Desde {format(new Date(openSession.opened_at), "dd MMM HH:mm", { locale: es })}
                </span>
              )}
            </div>
            {openSession ? (
              <p className="text-sm">
                Fondo de apertura:{" "}
                <strong className="tabular-nums">{formatUSD(openSession.opening_usd)}</strong> y{" "}
                <strong className="tabular-nums">{formatVES(openSession.opening_ves)}</strong>
              </p>
            ) : (
              <p className="text-sm text-[var(--muted-foreground)]">
                Abre una sesión de caja para vincular todas tus ventas en efectivo del turno y realizar arqueo al finalizar.
              </p>
            )}
          </div>

          <div className="flex items-center gap-6">
            <div>
              <p className="text-[11px] text-[var(--muted-foreground)]">Efectivo en caja (equiv.)</p>
              <p className="text-xl font-bold tabular-nums">{formatUSD(cashOnlyUsd)}</p>
            </div>
            <div>
              <p className="text-[11px] text-[var(--muted-foreground)]">Liquidez total cuentas</p>
              <p className="text-xl font-bold tabular-nums text-[var(--brand)]">
                {formatUSD(totalUsdLiquidity)}
              </p>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Accounts Grid */}
      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {accounts.map((acc) => {
          const bal = Number(acc.current_balance);
          const usdEquiv = acc.currency === "USD" ? bal : vesToUsd(bal, exchangeRate);
          return (
            <Card key={acc.id}>
              <CardContent className="p-4 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="h-10 w-10 rounded-full bg-[var(--brand-soft)] flex items-center justify-center">
                    {acc.account_type.startsWith("cash") ? (
                      <Wallet className="h-4 w-4 text-emerald-600" />
                    ) : (
                      <Landmark className="h-4 w-4 text-[var(--brand)]" />
                    )}
                  </div>
                  <Badge variant={acc.currency === "USD" ? "brand" : "info"}>
                    {acc.currency}
                  </Badge>
                </div>
                <div>
                  <p className="font-semibold text-sm truncate">{acc.name}</p>
                  <p className="text-[11px] text-[var(--muted-foreground)] truncate">
                    {acc.bank_name || acc.account_type} {acc.account_identifier ? `· ${acc.account_identifier}` : ""}
                  </p>
                </div>
                <div>
                  <p className="text-xl font-bold tabular-nums">
                    {acc.currency === "USD" ? formatUSD(bal) : formatVES(bal)}
                  </p>
                  {acc.currency === "VES" && (
                    <p className="text-xs text-[var(--muted-foreground)] tabular-nums">
                      ≈ {formatUSD(usdEquiv)}
                    </p>
                  )}
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>

      {/* Cash Closures History */}
      <Card>
        <CardHeader>
          <CardTitle>Historial de Aperturas y Cierres de Caja</CardTitle>
          <CardDescription>
            Control de arqueos y diferencias detectadas por turno.
          </CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          {recentSessions.length === 0 ? (
            <p className="p-6 text-sm text-[var(--muted-foreground)] text-center">
              Aún no hay sesiones de caja registradas.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-y border-[var(--border)] text-left text-xs text-[var(--muted-foreground)]">
                    <th className="p-3.5 font-medium">Apertura</th>
                    <th className="p-3.5 font-medium">Cierre</th>
                    <th className="p-3.5 font-medium">Estado</th>
                    <th className="p-3.5 font-medium text-right">Esperado USD</th>
                    <th className="p-3.5 font-medium text-right">Contado USD</th>
                    <th className="p-3.5 font-medium text-right">Diferencia USD</th>
                    <th className="p-3.5 font-medium text-right">Diferencia Bs.</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)]">
                  {recentSessions.map((s) => {
                    const diffUsd = Number(s.difference_usd ?? 0);
                    const diffVes = Number(s.difference_ves ?? 0);
                    return (
                      <tr key={s.id} className="hover:bg-[var(--muted)]/40">
                        <td className="p-3.5 text-xs tabular-nums">
                          {format(new Date(s.opened_at), "dd MMM HH:mm", { locale: es })}
                        </td>
                        <td className="p-3.5 text-xs tabular-nums text-[var(--muted-foreground)]">
                          {s.closed_at
                            ? format(new Date(s.closed_at), "dd MMM HH:mm", { locale: es })
                            : "En curso"}
                        </td>
                        <td className="p-3.5">
                          <Badge variant={s.status === "open" ? "success" : "secondary"}>
                            {s.status === "open" ? "Abierta" : "Cerrada"}
                          </Badge>
                        </td>
                        <td className="p-3.5 text-right tabular-nums">
                          {formatUSD(s.expected_usd)}
                        </td>
                        <td className="p-3.5 text-right tabular-nums">
                          {s.counted_usd !== null ? formatUSD(s.counted_usd) : "—"}
                        </td>
                        <td
                          className={`p-3.5 text-right font-semibold tabular-nums ${
                            s.status === "open"
                              ? "text-[var(--muted-foreground)]"
                              : Math.abs(diffUsd) < 0.05
                              ? "text-emerald-600"
                              : "text-red-600"
                          }`}
                        >
                          {s.status === "open" ? "—" : formatUSD(diffUsd)}
                        </td>
                        <td
                          className={`p-3.5 text-right font-semibold tabular-nums ${
                            s.status === "open"
                              ? "text-[var(--muted-foreground)]"
                              : Math.abs(diffVes) < 1
                              ? "text-emerald-600"
                              : "text-red-600"
                          }`}
                        >
                          {s.status === "open" ? "—" : formatVES(diffVes)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Open Cash Modal */}
      <Dialog open={openModal} onOpenChange={setOpenModal}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Apertura de Caja</DialogTitle>
            <DialogDescription>
              Ingresa el efectivo inicial disponible en caja al comenzar el turno.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleOpenSession} className="space-y-4">
            <div className="space-y-1.5">
              <Label>Caja</Label>
              <SelectNative value={registerId} onChange={(e) => setRegisterId(e.target.value)}>
                {registers.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </SelectNative>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>Efectivo inicial ($ USD)</Label>
                <Input
                  type="number"
                  step="0.01"
                  min="0"
                  required
                  className="tabular-nums font-semibold"
                  value={openingUsd}
                  onChange={(e) => setOpeningUsd(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Efectivo inicial (Bs.)</Label>
                <Input
                  type="number"
                  step="0.01"
                  min="0"
                  required
                  className="tabular-nums font-semibold"
                  value={openingVes}
                  onChange={(e) => setOpeningVes(e.target.value)}
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label>Observaciones</Label>
              <Input
                placeholder="Turno mañana / fondo de sencillo"
                value={openNotes}
                onChange={(e) => setOpenNotes(e.target.value)}
              />
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={() => setOpenModal(false)}>
                Cancelar
              </Button>
              <Button type="submit" disabled={isPending}>
                Abrir caja ahora
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Close & Arqueo Modal */}
      <Dialog open={closeModal} onOpenChange={setCloseModal}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Arqueo y Cierre de Caja</DialogTitle>
            <DialogDescription>
              Ingresa el efectivo físico contado en caja. El sistema calculará automáticamente el esperado y las diferencias.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleCloseSession} className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>Efectivo contado ($ USD)</Label>
                <Input
                  type="number"
                  step="0.01"
                  min="0"
                  required
                  className="tabular-nums font-semibold"
                  value={countedUsd}
                  onChange={(e) => setCountedUsd(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Efectivo contado (Bs.)</Label>
                <Input
                  type="number"
                  step="0.01"
                  min="0"
                  required
                  className="tabular-nums font-semibold"
                  value={countedVes}
                  onChange={(e) => setCountedVes(e.target.value)}
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label>Notas de cierre</Label>
              <Input
                placeholder="Observaciones del arqueo..."
                value={closeNotes}
                onChange={(e) => setCloseNotes(e.target.value)}
              />
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={() => setCloseModal(false)}>
                Cancelar
              </Button>
              <Button type="submit" variant="destructive" disabled={isPending}>
                Confirmar cierre de caja
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Transfer Modal */}
      <Dialog open={transferModal} onOpenChange={setTransferModal}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Transferencia entre Cuentas</DialogTitle>
            <DialogDescription>
              Convierte automáticamente entre USD y Bs. usando la tasa activa sin alterar tus ingresos ni ganancias.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleTransfer} className="space-y-4">
            <div className="space-y-1.5">
              <Label>Cuenta origen</Label>
              <SelectNative value={fromAcc} onChange={(e) => setFromAcc(e.target.value)}>
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} ({a.currency} · {Number(a.current_balance).toFixed(2)})
                  </option>
                ))}
              </SelectNative>
            </div>
            <div className="space-y-1.5">
              <Label>Cuenta destino</Label>
              <SelectNative value={toAcc} onChange={(e) => setToAcc(e.target.value)}>
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} ({a.currency})
                  </option>
                ))}
              </SelectNative>
            </div>
            <div className="space-y-1.5">
              <Label>Monto a transferir (en moneda de cuenta origen)</Label>
              <Input
                type="number"
                step="0.01"
                min="0.01"
                required
                className="tabular-nums font-semibold"
                value={transferAmount}
                onChange={(e) => setTransferAmount(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label>Descripción</Label>
              <Input
                placeholder="Ej. Depósito de ventas del día"
                value={transferNotes}
                onChange={(e) => setTransferNotes(e.target.value)}
              />
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={() => setTransferModal(false)}>
                Cancelar
              </Button>
              <Button type="submit" disabled={isPending}>
                Ejecutar transferencia
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* New Account Modal */}
      <Dialog open={accountModal} onOpenChange={setAccountModal}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Nueva Cuenta Financiera</DialogTitle>
            <DialogDescription>
              Agrega bancos, billeteras o cajas en dólares o bolívares. Nunca guardes claves bancarias aquí.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleCreateAccount} className="space-y-4">
            <div className="space-y-1.5">
              <Label>Nombre de la cuenta</Label>
              <Input
                required
                placeholder="Ej. BNC Pago Móvil / Efectivo Caja 2"
                value={accName}
                onChange={(e) => setAccName(e.target.value)}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>Tipo</Label>
                <SelectNative
                  value={accType}
                  onChange={(e) => setAccType(e.target.value as typeof accType)}
                >
                  <option value="cash_usd">Efectivo USD</option>
                  <option value="cash_ves">Efectivo Bs.</option>
                  <option value="bank_ves">Banco Venezuela (Bs.)</option>
                  <option value="pago_movil">Pago Móvil</option>
                  <option value="zelle">Zelle</option>
                  <option value="binance">Binance</option>
                  <option value="pos_terminal">Punto de Venta</option>
                  <option value="other">Otra</option>
                </SelectNative>
              </div>
              <div className="space-y-1.5">
                <Label>Moneda</Label>
                <SelectNative
                  value={accCurrency}
                  onChange={(e) => setAccCurrency(e.target.value as "USD" | "VES")}
                >
                  <option value="USD">Dólares (USD)</option>
                  <option value="VES">Bolívares (VES)</option>
                </SelectNative>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>Banco / Plataforma</Label>
                <Input
                  placeholder="Banesco, Zelle..."
                  value={bankName}
                  onChange={(e) => setBankName(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Saldo inicial</Label>
                <Input
                  type="number"
                  step="0.01"
                  className="tabular-nums"
                  value={initialBal}
                  onChange={(e) => setInitialBal(e.target.value)}
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label>Referencia pública (últimos 4 dígitos o teléfono)</Label>
              <Input
                placeholder="Ej. *4821"
                value={accIdentifier}
                onChange={(e) => setAccIdentifier(e.target.value)}
              />
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={() => setAccountModal(false)}>
                Cancelar
              </Button>
              <Button type="submit" disabled={isPending}>
                Crear cuenta
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
