"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { format } from "date-fns";
import { es } from "date-fns/locale";
import {
  Search,
  ShoppingCart,
  Plus,
  Minus,
  Trash2,
  CreditCard,
  Clock,
  UserPlus,
  SlidersHorizontal,
  AlertTriangle,
  Check,
  Package,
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
import {
  formatRate,
  formatUSD,
  formatVES,
  roundMoney,
  usdToVes,
  vesToUsd,
} from "@/lib/currency";
import { ReceiptModal, type ReceiptData } from "@/components/shared/receipt-modal";
import { processPosSaleAction, quickCreateCustomerAction } from "./actions";

export interface PosCategory {
  id: string;
  name: string;
  color: string;
}

export interface PosAddon {
  id: string;
  name: string;
  sale_price_usd: number;
}

export interface PosProduct {
  id: string;
  category_id: string | null;
  sku: string | null;
  name: string;
  description: string | null;
  image_url: string | null;
  product_type: "simple" | "combo" | "addon" | "variant";
  sale_price_usd: number;
  product_addons?: { addon_product_id: string }[];
}

export interface PosChannel {
  id: string;
  code: string;
  name: string;
  commission_pct: number;
  is_delivery: boolean;
}

export interface PosPaymentMethod {
  id: string;
  code: string;
  name: string;
  currency: "USD" | "VES";
  default_account_id: string | null;
  requires_reference: boolean;
}

export interface PosCustomer {
  id: string;
  full_name: string;
  phone: string | null;
  address: string | null;
}

interface CartLine {
  uid: string;
  product: PosProduct;
  quantity: number;
  addons: { addon_id: string; name: string; price_usd: number; quantity: number }[];
  notes: string;
}

interface PaymentSplit {
  uid: string;
  payment_method_id: string;
  amount_original: string;
  reference_code: string;
}

export function PosView({
  businessId,
  businessName,
  taxId,
  branchId,
  branchName,
  warehouseId,
  sellerName,
  openCashSessionId,
  exchangeRate,
  receiptDisclaimer,
  categories,
  products,
  addons,
  channels,
  paymentMethods,
  initialCustomers,
}: {
  businessId: string;
  businessName: string;
  taxId: string | null;
  branchId: string;
  branchName: string;
  warehouseId: string;
  sellerName: string;
  openCashSessionId: string | null;
  exchangeRate: number;
  receiptDisclaimer: string;
  categories: PosCategory[];
  products: PosProduct[];
  addons: PosAddon[];
  channels: PosChannel[];
  paymentMethods: PosPaymentMethod[];
  initialCustomers: PosCustomer[];
}) {
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [activeCategory, setActiveCategory] = useState("all");
  const [cart, setCart] = useState<CartLine[]>([]);
  const [channelId, setChannelId] = useState(channels[0]?.id ?? "");
  const [customers, setCustomers] = useState<PosCustomer[]>(initialCustomers);
  const [customerId, setCustomerId] = useState("");
  const [discountUsd, setDiscountUsd] = useState("0");
  const [deliveryFeeUsd, setDeliveryFeeUsd] = useState("0");
  const [orderNotes, setOrderNotes] = useState("");
  const [mobileCartOpen, setMobileCartOpen] = useState(false);

  // Customize product (addons + item notes)
  const [customizingProduct, setCustomizingProduct] = useState<PosProduct | null>(null);
  const [selectedAddonIds, setSelectedAddonIds] = useState<string[]>([]);
  const [itemNotes, setItemNotes] = useState("");

  // Quick customer modal
  const [customerModalOpen, setCustomerModalOpen] = useState(false);
  const [newCustName, setNewCustName] = useState("");
  const [newCustPhone, setNewCustPhone] = useState("");
  const [newCustAddress, setNewCustAddress] = useState("");

  // Checkout mixed payments modal
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [idempotencyKey, setIdempotencyKey] = useState<string>("");
  const [splits, setSplits] = useState<PaymentSplit[]>([]);

  // Post-sale receipt
  const [receiptData, setReceiptData] = useState<ReceiptData | null>(null);
  const [receiptOpen, setReceiptOpen] = useState(false);

  const [isPending, startTransition] = useTransition();

  const catMap = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);
  const pmMap = useMemo(() => new Map(paymentMethods.map((m) => [m.id, m])), [paymentMethods]);
  const activeChannel = channels.find((c) => c.id === channelId);

  const sellableProducts = useMemo(
    () =>
      products.filter((p) => {
        if (p.product_type === "addon") return false;
        if (activeCategory !== "all" && p.category_id !== activeCategory) return false;
        if (search.trim()) {
          const q = search.toLowerCase();
          return (
            p.name.toLowerCase().includes(q) || (p.sku ?? "").toLowerCase().includes(q)
          );
        }
        return true;
      }),
    [products, activeCategory, search]
  );

  const subtotalUsd = useMemo(
    () =>
      roundMoney(
        cart.reduce((sum, line) => {
          const addonTotal = line.addons.reduce(
            (aSum, a) => aSum + a.price_usd * a.quantity,
            0
          );
          return sum + (Number(line.product.sale_price_usd) + addonTotal) * line.quantity;
        }, 0),
        2
      ),
    [cart]
  );

  const discountNum = Math.min(Math.max(Number(discountUsd || 0), 0), subtotalUsd);
  const deliveryNum = activeChannel?.is_delivery
    ? Math.max(Number(deliveryFeeUsd || 0), 0)
    : 0;
  const totalUsd = roundMoney(Math.max(subtotalUsd - discountNum, 0) + deliveryNum, 2);
  const totalVes = usdToVes(totalUsd, exchangeRate);

  const paidUsd = useMemo(() => {
    return roundMoney(
      splits.reduce((sum, sp) => {
        const pm = pmMap.get(sp.payment_method_id);
        const amt = Number(sp.amount_original || 0);
        if (!pm || amt <= 0) return sum;
        return sum + (pm.currency === "USD" ? amt : vesToUsd(amt, exchangeRate));
      }, 0),
      2
    );
  }, [splits, pmMap, exchangeRate]);

  const remainingUsd = roundMoney(totalUsd - paidUsd, 2);

  function addDirectToCart(product: PosProduct) {
    setCart((prev) => {
      const existing = prev.find(
        (l) => l.product.id === product.id && l.addons.length === 0 && l.notes === ""
      );
      if (existing) {
        return prev.map((l) =>
          l.uid === existing.uid ? { ...l, quantity: l.quantity + 1 } : l
        );
      }
      return [
        ...prev,
        {
          uid: crypto.randomUUID(),
          product,
          quantity: 1,
          addons: [],
          notes: "",
        },
      ];
    });
  }

  function openCustomize(product: PosProduct) {
    setCustomizingProduct(product);
    setSelectedAddonIds([]);
    setItemNotes("");
  }

  function confirmCustomize() {
    if (!customizingProduct) return;
    const chosenAddons = selectedAddonIds
      .map((id) => addons.find((a) => a.id === id))
      .filter(Boolean)
      .map((a) => ({
        addon_id: a!.id,
        name: a!.name,
        price_usd: Number(a!.sale_price_usd),
        quantity: 1,
      }));

    setCart((prev) => [
      ...prev,
      {
        uid: crypto.randomUUID(),
        product: customizingProduct,
        quantity: 1,
        addons: chosenAddons,
        notes: itemNotes.trim(),
      },
    ]);
    setCustomizingProduct(null);
  }

  function updateQty(uid: string, delta: number) {
    setCart((prev) =>
      prev
        .map((l) => (l.uid === uid ? { ...l, quantity: l.quantity + delta } : l))
        .filter((l) => l.quantity > 0)
    );
  }

  function openCheckoutModal() {
    if (cart.length === 0) return;
    setIdempotencyKey(crypto.randomUUID());
    const defaultPm = paymentMethods[0];
    setSplits(
      defaultPm
        ? [
            {
              uid: crypto.randomUUID(),
              payment_method_id: defaultPm.id,
              amount_original:
                defaultPm.currency === "USD"
                  ? totalUsd.toFixed(2)
                  : totalVes.toFixed(2),
              reference_code: "",
            },
          ]
        : []
    );
    setCheckoutOpen(true);
  }

  function addPaymentSplit() {
    const nextPm = paymentMethods.find((m) => m.currency === "VES") ?? paymentMethods[0];
    if (!nextPm) return;
    const rem = Math.max(remainingUsd, 0);
    setSplits((prev) => [
      ...prev,
      {
        uid: crypto.randomUUID(),
        payment_method_id: nextPm.id,
        amount_original:
          nextPm.currency === "USD"
            ? rem.toFixed(2)
            : usdToVes(rem, exchangeRate).toFixed(2),
        reference_code: "",
      },
    ]);
  }

  function submitSale(mode: "completed" | "pending") {
    if (cart.length === 0) return;
    const key = idempotencyKey || crypto.randomUUID();
    const validPayments =
      mode === "completed"
        ? splits
            .filter((sp) => Number(sp.amount_original) > 0)
            .map((sp) => {
              const pm = pmMap.get(sp.payment_method_id);
              return {
                payment_method_id: sp.payment_method_id,
                financial_account_id: pm?.default_account_id ?? null,
                amount_original: Number(sp.amount_original),
                reference_code: sp.reference_code.trim() || undefined,
              };
            })
        : [];

    if (mode === "completed" && remainingUsd > 0.05) {
      toast.error(`Falta cubrir ${formatUSD(remainingUsd)} para completar el pago`);
      return;
    }

    const orderTypeMap = (activeChannel?.code ?? "dine_in") as
      | "dine_in"
      | "takeaway"
      | "own_delivery"
      | "whatsapp"
      | "yummy"
      | "web"
      | "other";

    startTransition(async () => {
      const res = await processPosSaleAction({
        businessId,
        branchId,
        warehouseId,
        cashSessionId: openCashSessionId,
        channelId: channelId || null,
        customerId: customerId || null,
        orderType: [
          "dine_in",
          "takeaway",
          "own_delivery",
          "whatsapp",
          "yummy",
          "web",
          "other",
        ].includes(orderTypeMap)
          ? orderTypeMap
          : "other",
        idempotencyKey: key,
        discountUsd: discountNum,
        deliveryFeeUsd: deliveryNum,
        notes: orderNotes,
        status: mode,
        items: cart.map((l) => ({
          product_id: l.product.id,
          quantity: l.quantity,
          notes: l.notes || undefined,
          addons: l.addons,
        })),
        payments: validPayments,
      });

      if (res.error) {
        toast.error(res.error);
        return;
      }

      const sale = res.sale!;
      const chosenCustomer = customers.find((c) => c.id === customerId);

      setReceiptData({
        businessName,
        taxId,
        branchName,
        saleNumber: sale.sale_number,
        orderNumber: sale.order_number,
        dateLabel: format(new Date(), "dd/MM/yyyy HH:mm", { locale: es }),
        sellerName,
        customerName: chosenCustomer?.full_name ?? null,
        customerPhone: chosenCustomer?.phone ?? null,
        channelName: activeChannel?.name ?? "Local",
        exchangeRate: Number(sale.exchange_rate_used),
        subtotalUsd,
        discountUsd: discountNum,
        deliveryFeeUsd: deliveryNum,
        totalUsd: Number(sale.total_usd),
        totalVes: Number(sale.total_ves),
        disclaimer: receiptDisclaimer,
        items: cart.map((l) => {
          const addTot = l.addons.reduce((s, a) => s + a.price_usd * a.quantity, 0);
          return {
            name: l.product.name,
            quantity: l.quantity,
            unitPriceUsd: Number(l.product.sale_price_usd) + addTot,
            lineTotalUsd: (Number(l.product.sale_price_usd) + addTot) * l.quantity,
            addons: l.addons,
            notes: l.notes,
          };
        }),
        payments: validPayments.map((p) => {
          const pm = pmMap.get(p.payment_method_id);
          return {
            methodName: pm?.name ?? "Pago",
            currency: pm?.currency ?? "USD",
            amountOriginal: p.amount_original,
            referenceCode: p.reference_code,
          };
        }),
      });

      setCart([]);
      setDiscountUsd("0");
      setDeliveryFeeUsd("0");
      setOrderNotes("");
      setCheckoutOpen(false);
      setMobileCartOpen(false);
      setReceiptOpen(true);

      toast.success(
        mode === "completed"
          ? `Venta ${sale.sale_number} cobrada y enviada a Cocina (${sale.order_number})`
          : `Pedido pendiente ${sale.order_number} enviado a Cocina`
      );
      router.refresh();
    });
  }

  function handleQuickCustomer(e: React.FormEvent) {
    e.preventDefault();
    startTransition(async () => {
      const res = await quickCreateCustomerAction({
        businessId,
        fullName: newCustName,
        phone: newCustPhone,
        address: newCustAddress,
      });
      if (res.error) toast.error(res.error);
      else if (res.customer) {
        setCustomers((prev) => [res.customer as PosCustomer, ...prev]);
        setCustomerId(res.customer.id);
        setNewCustName("");
        setNewCustPhone("");
        setNewCustAddress("");
        setCustomerModalOpen(false);
        toast.success("Cliente registrado y asignado");
      }
    });
  }

  const cartItemsCount = cart.reduce((s, l) => s + l.quantity, 0);

  const CartPanel = (
    <div className="flex flex-col h-full">
      {/* Channel & Customer */}
      <div className="p-4 border-b border-[var(--border)] space-y-2.5">
        <div className="flex items-center justify-between">
          <h2 className="font-semibold text-sm flex items-center gap-2">
            <ShoppingCart className="h-4 w-4 text-[var(--brand)]" />
            Orden actual
            {cartItemsCount > 0 && <Badge variant="brand">{cartItemsCount}</Badge>}
          </h2>
          {cart.length > 0 && (
            <button
              type="button"
              onClick={() => setCart([])}
              className="text-xs text-red-500 hover:underline cursor-pointer"
            >
              Vaciar
            </button>
          )}
        </div>

        <div className="grid grid-cols-2 gap-2">
          <SelectNative
            className="h-9 text-xs"
            value={channelId}
            onChange={(e) => setChannelId(e.target.value)}
          >
            {channels.map((ch) => (
              <option key={ch.id} value={ch.id}>
                {ch.name}
              </option>
            ))}
          </SelectNative>

          <div className="flex gap-1">
            <SelectNative
              className="h-9 text-xs flex-1"
              value={customerId}
              onChange={(e) => setCustomerId(e.target.value)}
            >
              <option value="">Cliente general</option>
              {customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.full_name}
                </option>
              ))}
            </SelectNative>
            <Button
              type="button"
              size="icon"
              variant="outline"
              className="h-9 w-9 shrink-0"
              onClick={() => setCustomerModalOpen(true)}
              title="Nuevo cliente rápido"
            >
              <UserPlus className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>
      </div>

      {/* Cart Items */}
      <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
        {cart.length === 0 ? (
          <div className="h-full min-h-[180px] flex flex-col items-center justify-center text-center text-xs text-[var(--muted-foreground)]">
            <ShoppingCart className="h-8 w-8 mb-2 opacity-25" />
            <p className="font-medium">Carrito vacío</p>
            <p className="mt-0.5">Toca cualquier producto para iniciar un pedido.</p>
          </div>
        ) : (
          cart.map((line) => {
            const addonSum = line.addons.reduce(
              (s, a) => s + a.price_usd * a.quantity,
              0
            );
            const lineTotal =
              (Number(line.product.sale_price_usd) + addonSum) * line.quantity;

            return (
              <div
                key={line.uid}
                className="rounded-xl border border-[var(--border)] bg-[var(--background)] p-3 space-y-2"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-semibold text-xs leading-snug">
                      {line.product.name}
                    </p>
                    {line.addons.length > 0 && (
                      <p className="text-[11px] text-[var(--brand)]">
                        + {line.addons.map((a) => a.name).join(", ")}
                      </p>
                    )}
                    {line.notes && (
                      <p className="text-[11px] text-[var(--muted-foreground)] italic">
                        “{line.notes}”
                      </p>
                    )}
                  </div>
                  <p className="text-xs font-bold tabular-nums shrink-0">
                    {formatUSD(lineTotal)}
                  </p>
                </div>

                <div className="flex items-center justify-between">
                  <div className="inline-flex items-center rounded-lg border border-[var(--border)] bg-[var(--card)]">
                    <button
                      type="button"
                      onClick={() => updateQty(line.uid, -1)}
                      className="h-7 w-7 flex items-center justify-center hover:bg-zinc-100 dark:hover:bg-zinc-800 rounded-l-lg cursor-pointer"
                    >
                      <Minus className="h-3 w-3" />
                    </button>
                    <span className="w-8 text-center text-xs font-bold tabular-nums">
                      {line.quantity}
                    </span>
                    <button
                      type="button"
                      onClick={() => updateQty(line.uid, 1)}
                      className="h-7 w-7 flex items-center justify-center hover:bg-zinc-100 dark:hover:bg-zinc-800 rounded-r-lg cursor-pointer"
                    >
                      <Plus className="h-3 w-3" />
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setCart((prev) => prev.filter((l) => l.uid !== line.uid))
                    }
                    className="p-1.5 text-[var(--muted-foreground)] hover:text-red-500 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Totals & Actions */}
      <div className="p-4 border-t border-[var(--border)] space-y-3 bg-[var(--muted)]/30">
        <div className="grid grid-cols-2 gap-2">
          <div>
            <Label className="text-[10px]">Descuento ($)</Label>
            <Input
              type="number"
              step="0.25"
              min="0"
              className="h-8 text-xs tabular-nums mt-1"
              value={discountUsd}
              onChange={(e) => setDiscountUsd(e.target.value)}
            />
          </div>
          {activeChannel?.is_delivery ? (
            <div>
              <Label className="text-[10px]">Delivery ($)</Label>
              <Input
                type="number"
                step="0.50"
                min="0"
                className="h-8 text-xs tabular-nums mt-1"
                value={deliveryFeeUsd}
                onChange={(e) => setDeliveryFeeUsd(e.target.value)}
              />
            </div>
          ) : (
            <div>
              <Label className="text-[10px]">Nota de orden</Label>
              <Input
                placeholder="Mesa 4 / Sin salsa..."
                className="h-8 text-xs mt-1"
                value={orderNotes}
                onChange={(e) => setOrderNotes(e.target.value)}
              />
            </div>
          )}
        </div>

        <div className="space-y-1 text-xs tabular-nums pt-1">
          <div className="flex justify-between text-[var(--muted-foreground)]">
            <span>Subtotal</span>
            <span>{formatUSD(subtotalUsd)}</span>
          </div>
          <div className="flex justify-between items-baseline">
            <span className="font-semibold text-sm">Total a cobrar</span>
            <div className="text-right">
              <p className="text-xl font-bold text-[var(--foreground)]">
                {formatUSD(totalUsd)}
              </p>
              <p className="text-xs font-medium text-[var(--brand)]">
                {formatVES(totalVes)}
              </p>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={cart.length === 0 || isPending}
            onClick={() => submitSale("pending")}
            className="col-span-1 text-xs px-2"
            title="Enviar a cocina como pendiente de pago"
          >
            <Clock className="h-3.5 w-3.5" />
            Pendiente
          </Button>
          <Button
            type="button"
            size="lg"
            disabled={cart.length === 0 || isPending}
            onClick={openCheckoutModal}
            className="col-span-2"
          >
            <CreditCard className="h-4 w-4" />
            Cobrar {formatUSD(totalUsd)}
          </Button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="space-y-4">
      {!openCashSessionId && (
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-800 dark:text-amber-300">
          <span className="flex items-center gap-2 font-medium">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            No tienes una sesión de caja abierta. Puedes cobrar, pero te recomendamos abrir caja para llevar arqueo exacto.
          </span>
          <Button size="sm" variant="outline" asChild>
            <Link href="/finance/accounts">Abrir caja</Link>
          </Button>
        </div>
      )}

      <div className="grid lg:grid-cols-12 gap-5 items-start">
        {/* Left Catalog Grid */}
        <div className="lg:col-span-8 space-y-4">
          {/* Search & Category Pills */}
          <div className="space-y-3">
            <div className="relative">
              <Search className="h-4 w-4 text-[var(--muted-foreground)] absolute left-3.5 top-3" />
              <Input
                placeholder="Buscar productos o combos por nombre o SKU..."
                className="pl-10 h-11 rounded-xl"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>

            <div className="flex gap-2 overflow-x-auto pb-1">
              <button
                type="button"
                onClick={() => setActiveCategory("all")}
                className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                  activeCategory === "all"
                    ? "bg-[var(--brand)] text-white"
                    : "border border-[var(--border)] bg-[var(--card)] text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
                }`}
              >
                Todos
              </button>
              {categories.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setActiveCategory(cat.id)}
                  className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                    activeCategory === cat.id
                      ? "bg-[var(--brand)] text-white"
                      : "border border-[var(--border)] bg-[var(--card)] text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
                  }`}
                >
                  {cat.name}
                </button>
              ))}
            </div>
          </div>

          {/* Products Grid */}
          {sellableProducts.length === 0 ? (
            <EmptyState
              icon={Package}
              title="No hay productos disponibles en POS"
              description="Crea productos en Productos y Combos o activa el catálogo de demostración en Configuración."
              action={
                <Button asChild>
                  <Link href="/products">Ir a Productos y Combos</Link>
                </Button>
              }
            />
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-3">
              {sellableProducts.map((p) => {
                const cat = p.category_id ? catMap.get(p.category_id) : null;
                const price = Number(p.sale_price_usd);
                const ves = usdToVes(price, exchangeRate);
                const inCartQty = cart
                  .filter((l) => l.product.id === p.id)
                  .reduce((s, l) => s + l.quantity, 0);

                return (
                  <Card
                    key={p.id}
                    className={`group overflow-hidden transition-all hover:border-[var(--brand)] flex flex-col ${
                      inCartQty > 0 ? "ring-1 ring-[var(--brand)]" : ""
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => addDirectToCart(p)}
                      className="text-left flex-1 flex flex-col cursor-pointer"
                    >
                      <div className="relative h-24 w-full bg-[var(--muted)] overflow-hidden">
                        {p.image_url ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={p.image_url}
                            alt={p.name}
                            className="h-full w-full object-cover group-hover:scale-105 transition-transform duration-200"
                          />
                        ) : (
                          <div
                            className="h-full w-full flex items-center justify-center text-white font-bold text-xl"
                            style={{ backgroundColor: cat?.color || "var(--brand)" }}
                          >
                            {p.name.slice(0, 2).toUpperCase()}
                          </div>
                        )}
                        {p.product_type === "combo" && (
                          <span className="absolute top-2 left-2 rounded-md bg-black/70 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                            COMBO
                          </span>
                        )}
                        {inCartQty > 0 && (
                          <span className="absolute top-2 right-2 h-6 min-w-6 px-1.5 rounded-full bg-[var(--brand)] text-white text-xs font-bold flex items-center justify-center tabular-nums shadow">
                            {inCartQty}
                          </span>
                        )}
                      </div>

                      <div className="p-3 flex-1 flex flex-col justify-between gap-2">
                        <p className="font-semibold text-xs sm:text-sm leading-tight line-clamp-2">
                          {p.name}
                        </p>
                        <div className="tabular-nums">
                          <p className="text-sm font-bold">{formatUSD(price)}</p>
                          <p className="text-[11px] text-[var(--muted-foreground)]">
                            {formatVES(ves)}
                          </p>
                        </div>
                      </div>
                    </button>

                    <div className="px-3 py-1.5 border-t border-[var(--border)] bg-[var(--muted)]/30 flex justify-end">
                      <button
                        type="button"
                        onClick={() => openCustomize(p)}
                        className="text-[11px] font-medium text-[var(--muted-foreground)] hover:text-[var(--brand)] flex items-center gap-1 cursor-pointer"
                      >
                        <SlidersHorizontal className="h-3 w-3" />
                        Extras / Nota
                      </button>
                    </div>
                  </Card>
                );
              })}
            </div>
          )}
        </div>

        {/* Right Desktop Sticky Cart */}
        <Card className="hidden lg:flex lg:col-span-4 flex-col sticky top-20 h-[calc(100vh-6.5rem)] overflow-hidden">
          {CartPanel}
        </Card>
      </div>

      {/* Mobile Floating Cart Trigger */}
      {cartItemsCount > 0 && (
        <div className="lg:hidden fixed bottom-[76px] inset-x-4 z-20">
          <Button
            size="lg"
            className="w-full shadow-xl justify-between"
            onClick={() => setMobileCartOpen(true)}
          >
            <span className="flex items-center gap-2">
              <ShoppingCart className="h-4 w-4" />
              Ver carrito ({cartItemsCount})
            </span>
            <span className="tabular-nums font-bold">
              {formatUSD(totalUsd)} · {formatVES(totalVes)}
            </span>
          </Button>
        </div>
      )}

      {/* Mobile Cart Sheet Modal */}
      <Dialog open={mobileCartOpen} onOpenChange={setMobileCartOpen}>
        <DialogContent className="p-0 max-w-md h-[85vh] flex flex-col">
          <DialogHeader className="sr-only">
            <DialogTitle>Carrito POS</DialogTitle>
          </DialogHeader>
          {CartPanel}
        </DialogContent>
      </Dialog>

      {/* Product Addons & Item Notes Modal */}
      <Dialog
        open={Boolean(customizingProduct)}
        onOpenChange={(o) => !o && setCustomizingProduct(null)}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{customizingProduct?.name}</DialogTitle>
            <DialogDescription>
              Selecciona ingredientes adicionales y observaciones para cocina.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            {addons.length > 0 && (
              <div className="space-y-2">
                <Label>Ingredientes adicionales</Label>
                <div className="grid grid-cols-2 gap-2">
                  {addons.map((a) => {
                    const active = selectedAddonIds.includes(a.id);
                    return (
                      <button
                        key={a.id}
                        type="button"
                        onClick={() =>
                          setSelectedAddonIds((prev) =>
                            active ? prev.filter((id) => id !== a.id) : [...prev, a.id]
                          )
                        }
                        className={`rounded-xl border p-2.5 text-left text-xs transition-colors cursor-pointer ${
                          active
                            ? "border-[var(--brand)] bg-[color-mix(in_srgb,var(--brand)_12%,transparent)]"
                            : "border-[var(--border)]"
                        }`}
                      >
                        <p className="font-semibold">{a.name}</p>
                        <p className="text-[var(--muted-foreground)] tabular-nums">
                          +{formatUSD(a.sale_price_usd)}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="space-y-1.5">
              <Label>Observación para cocina</Label>
              <Input
                placeholder="Ej. Sin cebolla, extra salsa de ajo..."
                value={itemNotes}
                onChange={(e) => setItemNotes(e.target.value)}
              />
            </div>

            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setCustomizingProduct(null)}>
                Cancelar
              </Button>
              <Button onClick={confirmCustomize}>
                <Plus className="h-4 w-4" />
                Agregar al carrito
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Mixed Multi-Currency Checkout Modal */}
      <Dialog open={checkoutOpen} onOpenChange={setCheckoutOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Cobrar Venta (Multimoneda USD + Bs.)</DialogTitle>
            <DialogDescription>
              Puedes combinar varios métodos de pago. Tasa activa:{" "}
              <strong>Bs. {formatRate(exchangeRate)} / $</strong>.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 rounded-xl border border-[var(--border)] bg-[var(--muted)]/50 p-3.5 tabular-nums">
              <div>
                <p className="text-[11px] text-[var(--muted-foreground)]">Total a pagar</p>
                <p className="text-xl font-bold">{formatUSD(totalUsd)}</p>
                <p className="text-xs font-medium text-[var(--brand)]">
                  {formatVES(totalVes)}
                </p>
              </div>
              <div className="text-right">
                <p className="text-[11px] text-[var(--muted-foreground)]">
                  {remainingUsd > 0.01 ? "Falta por cubrir" : "Cambio / Vuelto"}
                </p>
                <p
                  className={`text-xl font-bold ${
                    remainingUsd > 0.01
                      ? "text-amber-600 dark:text-amber-400"
                      : "text-emerald-600 dark:text-emerald-400"
                  }`}
                >
                  {formatUSD(Math.abs(remainingUsd))}
                </p>
                <p className="text-xs text-[var(--muted-foreground)]">
                  {formatVES(usdToVes(Math.abs(remainingUsd), exchangeRate))}
                </p>
              </div>
            </div>

            {/* Payment Splits */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <Label>Métodos de pago</Label>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={addPaymentSplit}
                >
                  <Plus className="h-3.5 w-3.5" />
                  Combinar otro pago
                </Button>
              </div>

              {splits.map((sp, idx) => {
                const pm = pmMap.get(sp.payment_method_id);
                return (
                  <div
                    key={sp.uid}
                    className="rounded-xl border border-[var(--border)] p-3 space-y-2"
                  >
                    <div className="grid grid-cols-12 gap-2 items-center">
                      <div className="col-span-6">
                        <SelectNative
                          className="h-9 text-xs"
                          value={sp.payment_method_id}
                          onChange={(e) => {
                            const newPm = pmMap.get(e.target.value);
                            const next = [...splits];
                            next[idx] = {
                              ...next[idx],
                              payment_method_id: e.target.value,
                              amount_original:
                                splits.length === 1 && newPm
                                  ? newPm.currency === "USD"
                                    ? totalUsd.toFixed(2)
                                    : totalVes.toFixed(2)
                                  : next[idx].amount_original,
                            };
                            setSplits(next);
                          }}
                        >
                          {paymentMethods.map((m) => (
                            <option key={m.id} value={m.id}>
                              {m.name} ({m.currency})
                            </option>
                          ))}
                        </SelectNative>
                      </div>
                      <div className="col-span-5">
                        <Input
                          type="number"
                          step="0.01"
                          min="0"
                          className="h-9 text-xs tabular-nums font-semibold"
                          placeholder={pm?.currency === "VES" ? "Monto Bs." : "Monto $"}
                          value={sp.amount_original}
                          onChange={(e) => {
                            const next = [...splits];
                            next[idx] = {
                              ...next[idx],
                              amount_original: e.target.value,
                            };
                            setSplits(next);
                          }}
                        />
                      </div>
                      <div className="col-span-1 flex justify-end">
                        {splits.length > 1 && (
                          <button
                            type="button"
                            onClick={() =>
                              setSplits((prev) => prev.filter((_, i) => i !== idx))
                            }
                            className="p-1 text-red-500 cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    {pm?.requires_reference && (
                      <Input
                        className="h-8 text-xs"
                        placeholder="Referencia Pago Móvil / Zelle / Transferencia (opcional)"
                        value={sp.reference_code}
                        onChange={(e) => {
                          const next = [...splits];
                          next[idx] = { ...next[idx], reference_code: e.target.value };
                          setSplits(next);
                        }}
                      />
                    )}
                  </div>
                );
              })}
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button variant="ghost" onClick={() => setCheckoutOpen(false)}>
                Cancelar
              </Button>
              <Button
                variant="success"
                disabled={isPending || remainingUsd > 0.05}
                onClick={() => submitSale("completed")}
              >
                <Check className="h-4 w-4" />
                {isPending ? "Procesando venta..." : "Confirmar y emitir ticket"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Quick Create Customer Modal */}
      <Dialog open={customerModalOpen} onOpenChange={setCustomerModalOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Cliente Rápido</DialogTitle>
            <DialogDescription>
              Registra al cliente para acumular historial, puntos y enviar comprobante por WhatsApp.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleQuickCustomer} className="space-y-3">
            <div className="space-y-1.5">
              <Label>Nombre completo</Label>
              <Input
                required
                placeholder="Ej. Luis Pérez"
                value={newCustName}
                onChange={(e) => setNewCustName(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label>WhatsApp / Teléfono</Label>
              <Input
                placeholder="+58 412 000 0000"
                value={newCustPhone}
                onChange={(e) => setNewCustPhone(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label>Dirección (delivery)</Label>
              <Input
                placeholder="Urbanización / referencia"
                value={newCustAddress}
                onChange={(e) => setNewCustAddress(e.target.value)}
              />
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <Button
                type="button"
                variant="ghost"
                onClick={() => setCustomerModalOpen(false)}
              >
                Cancelar
              </Button>
              <Button type="submit" disabled={isPending}>
                Guardar cliente
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Post-sale Internal Receipt & WhatsApp Modal */}
      <ReceiptModal
        open={receiptOpen}
        onOpenChange={setReceiptOpen}
        receipt={receiptData}
      />
    </div>
  );
}
