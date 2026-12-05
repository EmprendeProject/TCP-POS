"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { format } from "date-fns";
import { es } from "date-fns/locale";
import {
  Search,
  ShoppingBag,
  Plus,
  Minus,
  Trash2,
  Clock,
  UserPlus,
  SlidersHorizontal,
  AlertTriangle,
  Check,
  Package,
  ChevronUp,
  ChevronDown,
  Store,
  User,
  Tag,
  Truck,
  StickyNote,
} from "lucide-react";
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

  // Soft-pill toggles inside Checkout
  const [showDiscountInput, setShowDiscountInput] = useState(false);
  const [showDeliveryInput, setShowDeliveryInput] = useState(false);
  const [showNotesInput, setShowNotesInput] = useState(false);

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
  const deliveryNum = Math.max(Number(deliveryFeeUsd || 0), 0);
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

  function incrementProductOnCard(product: PosProduct) {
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

  function decrementProductOnCard(productId: string) {
    setCart((prev) => {
      const idx = [...prev].reverse().findIndex((l) => l.product.id === productId);
      if (idx === -1) return prev;
      const realIdx = prev.length - 1 - idx;
      const target = prev[realIdx];
      if (target.quantity <= 1) {
        return prev.filter((_, i) => i !== realIdx);
      }
      return prev.map((l, i) =>
        i === realIdx ? { ...l, quantity: l.quantity - 1 } : l
      );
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
    setMobileCartOpen(false);
    setIdempotencyKey(crypto.randomUUID());
    setShowDiscountInput(Number(discountUsd) > 0);
    setShowDeliveryInput(Boolean(activeChannel?.is_delivery) || Number(deliveryFeeUsd) > 0);
    setShowNotesInput(Boolean(orderNotes.trim()));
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
          ? `Venta ${sale.sale_number} cobrada y enviada a Despacho (${sale.order_number})`
          : `Pedido pendiente ${sale.order_number} enviado a Despacho`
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

  const CartSheetBody = (
    <div className="flex flex-col h-full">
      {/* Header matching reference: "v 2 Items" + "Clear Items" */}
      <div className="px-5 py-4 border-b border-[var(--border)] flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className="h-8 w-8 rounded-full bg-[var(--brand-soft)] text-[var(--brand)] flex items-center justify-center">
            <ChevronDown className="h-4 w-4" />
          </span>
          <h2 className="font-bold text-base">
            {cartItemsCount} {cartItemsCount === 1 ? "Ítem" : "Ítems"}
          </h2>
        </div>
        {cart.length > 0 && (
          <button
            type="button"
            onClick={() => setCart([])}
            className="text-xs font-semibold text-red-500 hover:text-red-600 cursor-pointer"
          >
            Vaciar carrito
          </button>
        )}
      </div>

      {/* Cart Items */}
      <div className="flex-1 overflow-y-auto px-5 py-3 divide-y divide-[var(--border)]">
        {cart.length === 0 ? (
          <div className="h-full min-h-[200px] flex flex-col items-center justify-center text-center text-xs text-[var(--muted-foreground)]">
            <div className="h-14 w-14 rounded-full bg-[var(--brand-soft)] text-[var(--brand)] flex items-center justify-center mb-3">
              <ShoppingBag className="h-6 w-6" />
            </div>
            <p className="font-semibold text-sm text-[var(--foreground)]">Tu pedido está vacío</p>
            <p className="mt-1 max-w-[220px]">
              Toca el botón + en cualquier producto o combo para comenzar.
            </p>
          </div>
        ) : (
          cart.map((line) => {
            const cat = line.product.category_id ? catMap.get(line.product.category_id) : null;
            const addonSum = line.addons.reduce(
              (s, a) => s + a.price_usd * a.quantity,
              0
            );
            const unitFinal = Number(line.product.sale_price_usd) + addonSum;
            const lineTotal = unitFinal * line.quantity;

            return (
              <div key={line.uid} className="py-3.5 flex items-center gap-3">
                {/* Thumbnail */}
                {line.product.image_url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={line.product.image_url}
                    alt={line.product.name}
                    className="h-12 w-12 rounded-2xl object-cover shrink-0 border border-[var(--border)]"
                  />
                ) : (
                  <div
                    className="h-12 w-12 rounded-2xl flex items-center justify-center text-white font-bold text-xs shrink-0"
                    style={{ backgroundColor: cat?.color || "var(--brand)" }}
                  >
                    {line.product.name.slice(0, 2).toUpperCase()}
                  </div>
                )}

                <div className="flex-1 min-w-0">
                  <p className="font-semibold text-sm leading-tight truncate">
                    {line.product.name}
                  </p>
                  <p className="text-xs text-[var(--muted-foreground)] tabular-nums mt-0.5">
                    {line.quantity} × {formatUSD(unitFinal)}
                  </p>
                  {line.addons.length > 0 && (
                    <p className="text-[11px] text-[var(--brand)] truncate">
                      + {line.addons.map((a) => a.name).join(", ")}
                    </p>
                  )}
                  {line.notes && (
                    <p className="text-[11px] text-[var(--muted-foreground)] italic truncate">
                      “{line.notes}”
                    </p>
                  )}
                </div>

                <div className="flex flex-col items-end gap-1.5 shrink-0">
                  {/* Inline - qty + pills */}
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => updateQty(line.uid, -1)}
                      className="h-7 w-7 rounded-full bg-[var(--brand-soft)] text-[var(--brand-ink)] flex items-center justify-center cursor-pointer active:scale-95"
                    >
                      <Minus className="h-3.5 w-3.5" />
                    </button>
                    <span className="w-5 text-center text-xs font-bold tabular-nums">
                      {line.quantity}
                    </span>
                    <button
                      type="button"
                      onClick={() => updateQty(line.uid, 1)}
                      className="h-7 w-7 rounded-full bg-[var(--brand)] text-white flex items-center justify-center cursor-pointer active:scale-95"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold text-[var(--brand)] tabular-nums">
                      {formatUSD(lineTotal)}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setCart((prev) => prev.filter((l) => l.uid !== line.uid))
                      }
                      className="text-[var(--muted-foreground)] hover:text-red-500 cursor-pointer"
                      aria-label="Eliminar ítem"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Subtotal + Continue Billing Pill CTA */}
      <div className="p-5 border-t border-[var(--border)] bg-[var(--header-bg)]/50 space-y-3">
        <div className="flex items-baseline justify-between tabular-nums">
          <span className="text-sm font-semibold text-[var(--muted-foreground)]">
            Subtotal
          </span>
          <div className="text-right">
            <p className="text-xl font-bold">{formatUSD(totalUsd)}</p>
            <p className="text-xs font-semibold text-[var(--brand)]">
              {formatVES(totalVes)}
            </p>
          </div>
        </div>

        <Button
          type="button"
          size="lg"
          disabled={cart.length === 0 || isPending}
          onClick={openCheckoutModal}
          className="w-full"
        >
          Continuar al cobro
        </Button>
      </div>
    </div>
  );

  return (
    <div className="space-y-4">
      {!openCashSessionId && (
        <div className="rounded-2xl border border-amber-500/35 bg-amber-500/10 px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-900 dark:text-amber-300">
          <span className="flex items-center gap-2 font-semibold">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            Caja cerrada — abre turno para llevar arqueo exacto de efectivo.
          </span>
          <Button size="sm" variant="soft" asChild>
            <Link href="/finance/accounts">Abrir caja</Link>
          </Button>
        </div>
      )}

      <div className="grid lg:grid-cols-12 gap-5 items-start">
        {/* Catalog Column (Full width on phone, split on iPad landscape & desktop) */}
        <div className="lg:col-span-8 space-y-4 pb-20 lg:pb-0">
          {/* Header & Pill Search */}
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h1 className="text-xl sm:text-2xl font-bold tracking-tight">
                Punto de Venta
              </h1>
              <Button variant="outline" size="sm" asChild>
                <Link href="/products">+ Ítem</Link>
              </Button>
            </div>

            <div className="relative">
              <Search className="h-4 w-4 text-[var(--muted-foreground)] absolute left-4 top-3.5" />
              <Input
                placeholder="Buscar productos, packs o SKU..."
                className="pl-11 h-11 rounded-full bg-[var(--card)] shadow-soft"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>

            {/* Category Soft Pills */}
            <div className="flex gap-2 overflow-x-auto pb-1 no-scrollbar">
              <button
                type="button"
                onClick={() => setActiveCategory("all")}
                className={`shrink-0 rounded-full px-4 py-2 text-xs font-semibold transition-all cursor-pointer ${
                  activeCategory === "all"
                    ? "bg-[var(--brand-tint)] text-[var(--brand-ink)] ring-1 ring-[var(--brand)]/30"
                    : "bg-[var(--card)] border border-[var(--border)] text-[var(--muted-foreground)]"
                }`}
              >
                Todos
              </button>
              {categories.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setActiveCategory(cat.id)}
                  className={`shrink-0 rounded-full px-4 py-2 text-xs font-semibold transition-all cursor-pointer ${
                    activeCategory === cat.id
                      ? "bg-[var(--brand-tint)] text-[var(--brand-ink)] ring-1 ring-[var(--brand)]/30"
                      : "bg-[var(--card)] border border-[var(--border)] text-[var(--muted-foreground)]"
                  }`}
                >
                  {cat.name}
                </button>
              ))}
            </div>
          </div>

          {/* 2-col Phone / 3-col iPad / 3-4 col Desktop Product Grid */}
          {sellableProducts.length === 0 ? (
            <EmptyState
              icon={Package}
              title="No hay productos disponibles"
              description="Crea productos en Productos y Combos o carga el catálogo de demostración desde Configuración."
              action={
                <Button asChild>
                  <Link href="/products">Ir a Productos</Link>
                </Button>
              }
            />
          ) : (
            <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-3 sm:gap-4">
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
                    className={`p-2.5 flex flex-col justify-between transition-all ${
                      inCartQty > 0
                        ? "border-[var(--brand)] ring-1 ring-[var(--brand)]/30"
                        : "hover:border-[var(--brand)]/50"
                    }`}
                  >
                    {/* Clickable top visual */}
                    <button
                      type="button"
                      onClick={() => incrementProductOnCard(p)}
                      className="text-left w-full cursor-pointer group"
                    >
                      <div className="relative h-28 sm:h-32 w-full rounded-xl bg-[var(--brand-soft)] overflow-hidden">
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
                          <span className="absolute top-2 left-2 rounded-full bg-stone-950/75 px-2 py-0.5 text-[10px] font-bold text-white">
                            COMBO
                          </span>
                        )}

                        {/* Selected Check Circle (exact reference motif) */}
                        {inCartQty > 0 && (
                          <span className="absolute top-2 right-2 h-6 w-6 rounded-full bg-[var(--brand)] text-white flex items-center justify-center shadow">
                            <Check className="h-3.5 w-3.5 stroke-[3]" />
                          </span>
                        )}
                      </div>

                      <div className="pt-2.5 pb-1 px-0.5 flex items-start justify-between gap-1">
                        <p className="font-bold text-xs sm:text-sm leading-snug line-clamp-2">
                          {p.name}
                        </p>
                      </div>
                    </button>

                    {/* Bottom Price + Inline "- qty +" Tactile Controls */}
                    <div className="pt-1.5 px-0.5 space-y-1.5">
                      <div className="flex items-end justify-between gap-1">
                        <div className="tabular-nums leading-tight">
                          <p className="text-sm sm:text-base font-bold">
                            {formatUSD(price)}
                          </p>
                          <p className="text-[10px] text-[var(--muted-foreground)] font-medium">
                            {formatVES(ves)}
                          </p>
                        </div>

                        {inCartQty === 0 ? (
                          <button
                            type="button"
                            onClick={() => incrementProductOnCard(p)}
                            className="h-8 w-8 rounded-full bg-[var(--brand)] text-white flex items-center justify-center shadow-sm active:scale-90 transition-transform cursor-pointer shrink-0"
                            aria-label={`Agregar ${p.name}`}
                          >
                            <Plus className="h-4 w-4 stroke-[2.5]" />
                          </button>
                        ) : (
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => decrementProductOnCard(p.id)}
                              className="h-7 w-7 rounded-full bg-[var(--brand-soft)] text-[var(--brand-ink)] flex items-center justify-center active:scale-90 transition-transform cursor-pointer"
                              aria-label={`Restar ${p.name}`}
                            >
                              <Minus className="h-3.5 w-3.5" />
                            </button>
                            <span className="min-w-[18px] text-center text-xs font-bold tabular-nums">
                              {inCartQty}
                            </span>
                            <button
                              type="button"
                              onClick={() => incrementProductOnCard(p)}
                              className="h-7 w-7 rounded-full bg-[var(--brand)] text-white flex items-center justify-center active:scale-90 transition-transform cursor-pointer"
                              aria-label={`Sumar ${p.name}`}
                            >
                              <Plus className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() => openCustomize(p)}
                        className="w-full rounded-full bg-[var(--brand-soft)]/75 hover:bg-[var(--brand-tint)] py-1 text-[10px] font-semibold text-[var(--muted-foreground)] hover:text-[var(--brand-ink)] flex items-center justify-center gap-1 transition-colors cursor-pointer"
                      >
                        <SlidersHorizontal className="h-2.5 w-2.5" />
                        Extras / Nota
                      </button>
                    </div>
                  </Card>
                );
              })}
            </div>
          )}
        </div>

        {/* Sticky Order Sheet on iPad Landscape & Desktop */}
        <Card className="hidden lg:flex lg:col-span-4 flex-col sticky top-20 h-[calc(100vh-6.5rem)] overflow-hidden rounded-3xl">
          {CartSheetBody}
        </Card>
      </div>

      {/* Mobile & iPad Portrait Fixed Summary Bar right above Floating Pill Dock */}
      {cartItemsCount > 0 && (
        <div className="lg:hidden fixed bottom-[82px] inset-x-3 z-20 flex justify-center pointer-events-none pb-[env(safe-area-inset-bottom)]">
          <div className="pointer-events-auto w-full max-w-md rounded-2xl border border-[var(--border)] bg-[var(--card)]/98 backdrop-blur-md px-4 py-2.5 shadow-float flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => setMobileCartOpen(true)}
              className="flex items-center gap-2.5 text-left cursor-pointer min-w-0"
            >
              <span className="h-8 w-8 rounded-full bg-[var(--brand-soft)] text-[var(--brand)] flex items-center justify-center shrink-0">
                <ChevronUp className="h-4 w-4" />
              </span>
              <div className="min-w-0 tabular-nums">
                <p className="text-[11px] font-medium text-[var(--muted-foreground)] leading-none">
                  {cartItemsCount} {cartItemsCount === 1 ? "ítem" : "ítems"}
                </p>
                <p className="text-base font-bold leading-tight mt-0.5">
                  {formatUSD(totalUsd)}{" "}
                  <span className="text-[11px] font-semibold text-[var(--brand)]">
                    · {formatVES(totalVes)}
                  </span>
                </p>
              </div>
            </button>

            <Button size="default" onClick={openCheckoutModal} className="shrink-0 px-6">
              Siguiente
            </Button>
          </div>
        </div>
      )}

      {/* Mobile & iPad Slide-Up Cart Bottom Sheet */}
      <Dialog open={mobileCartOpen} onOpenChange={setMobileCartOpen}>
        <DialogContent className="p-0 max-w-md h-[80dvh] flex flex-col overflow-hidden">
          <DialogHeader className="sr-only">
            <DialogTitle>Resumen del Pedido</DialogTitle>
          </DialogHeader>
          {CartSheetBody}
        </DialogContent>
      </Dialog>

      {/* Product Addons & Item Notes Bottom Sheet */}
      <Dialog
        open={Boolean(customizingProduct)}
        onOpenChange={(o) => !o && setCustomizingProduct(null)}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{customizingProduct?.name}</DialogTitle>
            <DialogDescription>
              Agrega extras opcionales o detalle específico del artículo.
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
                        className={`rounded-2xl border p-3 text-left text-xs transition-colors cursor-pointer ${
                          active
                            ? "border-[var(--brand)] bg-[var(--brand-tint)] text-[var(--brand-ink)]"
                            : "border-[var(--border)] bg-[var(--background)]"
                        }`}
                      >
                        <p className="font-bold">{a.name}</p>
                        <p className="opacity-80 tabular-nums mt-0.5">
                          +{formatUSD(a.sale_price_usd)}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="space-y-1.5">
              <Label>Detalle / observación del artículo</Label>
              <Input
                placeholder="Ej. Color, talla, envoltura de regalo..."
                value={itemNotes}
                onChange={(e) => setItemNotes(e.target.value)}
              />
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <Button variant="outline" onClick={() => setCustomizingProduct(null)}>
                Cancelar
              </Button>
              <Button onClick={confirmCustomize}>
                <Plus className="h-4 w-4" />
                Agregar al pedido
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Confirm Sale / Multi-Currency Checkout Sheet (Reference Screen #5) */}
      <Dialog open={checkoutOpen} onOpenChange={setCheckoutOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Confirmar Venta</DialogTitle>
            <DialogDescription>
              Tasa activa: <strong>Bs. {formatRate(exchangeRate)} / $1</strong> · Puedes combinar USD y Bs.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            {/* Channel & Customer Stacked Soft Cards */}
            <div className="grid sm:grid-cols-2 gap-2.5">
              <div className="rounded-2xl border border-[var(--border)] bg-[var(--background)] p-3 flex items-center gap-2.5">
                <span className="h-9 w-9 rounded-full bg-[var(--brand-tint)] text-[var(--brand-ink)] flex items-center justify-center shrink-0">
                  <Store className="h-4 w-4" />
                </span>
                <div className="flex-1 min-w-0">
                  <p className="text-[10px] font-semibold text-[var(--muted-foreground)] uppercase">
                    Canal
                  </p>
                  <select
                    value={channelId}
                    onChange={(e) => setChannelId(e.target.value)}
                    className="w-full bg-transparent text-xs font-bold focus:outline-none cursor-pointer"
                  >
                    {channels.map((ch) => (
                      <option key={ch.id} value={ch.id}>
                        {ch.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="rounded-2xl border border-[var(--border)] bg-[var(--background)] p-3 flex items-center gap-2">
                <span className="h-9 w-9 rounded-full bg-[var(--brand-tint)] text-[var(--brand-ink)] flex items-center justify-center shrink-0">
                  <User className="h-4 w-4" />
                </span>
                <div className="flex-1 min-w-0">
                  <p className="text-[10px] font-semibold text-[var(--muted-foreground)] uppercase">
                    Cliente
                  </p>
                  <select
                    value={customerId}
                    onChange={(e) => setCustomerId(e.target.value)}
                    className="w-full bg-transparent text-xs font-bold focus:outline-none cursor-pointer"
                  >
                    <option value="">Cliente general</option>
                    {customers.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.full_name}
                      </option>
                    ))}
                  </select>
                </div>
                <button
                  type="button"
                  onClick={() => setCustomerModalOpen(true)}
                  className="h-8 w-8 rounded-full bg-[var(--brand-soft)] text-[var(--brand)] flex items-center justify-center shrink-0 cursor-pointer"
                  title="Nuevo cliente"
                >
                  <UserPlus className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            {/* Soft Peach Optional Modifiers (+ Descuento, + Delivery, + Nota) */}
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="soft"
                size="sm"
                onClick={() => setShowDiscountInput((v) => !v)}
              >
                <Tag className="h-3.5 w-3.5" />
                + Descuento
              </Button>
              <Button
                type="button"
                variant="soft"
                size="sm"
                onClick={() => setShowDeliveryInput((v) => !v)}
              >
                <Truck className="h-3.5 w-3.5" />
                + Delivery
              </Button>
              <Button
                type="button"
                variant="soft"
                size="sm"
                onClick={() => setShowNotesInput((v) => !v)}
              >
                <StickyNote className="h-3.5 w-3.5" />
                + Nota
              </Button>
            </div>

            {(showDiscountInput || showDeliveryInput || showNotesInput) && (
              <div className="grid sm:grid-cols-2 gap-2.5 rounded-2xl bg-[var(--brand-soft)]/70 p-3">
                {showDiscountInput && (
                  <div className="space-y-1">
                    <Label>Descuento ($ USD)</Label>
                    <Input
                      type="number"
                      step="0.25"
                      min="0"
                      className="h-9 text-xs tabular-nums"
                      value={discountUsd}
                      onChange={(e) => setDiscountUsd(e.target.value)}
                    />
                  </div>
                )}
                {showDeliveryInput && (
                  <div className="space-y-1">
                    <Label>Costo Delivery ($ USD)</Label>
                    <Input
                      type="number"
                      step="0.50"
                      min="0"
                      className="h-9 text-xs tabular-nums"
                      value={deliveryFeeUsd}
                      onChange={(e) => setDeliveryFeeUsd(e.target.value)}
                    />
                  </div>
                )}
                {showNotesInput && (
                  <div className="sm:col-span-2 space-y-1">
                    <Label>Observación del pedido</Label>
                    <Input
                      placeholder="Mesa 4 / Entregar en recepción..."
                      className="h-9 text-xs"
                      value={orderNotes}
                      onChange={(e) => setOrderNotes(e.target.value)}
                    />
                  </div>
                )}
              </div>
            )}

            {/* Total & Remaining Dual Card */}
            <div className="grid grid-cols-2 gap-3 rounded-2xl border border-[var(--border)] bg-[var(--brand-soft)]/80 p-4 tabular-nums">
              <div>
                <p className="text-[11px] font-medium text-[var(--muted-foreground)]">
                  Total a cobrar
                </p>
                <p className="text-2xl font-bold">{formatUSD(totalUsd)}</p>
                <p className="text-xs font-bold text-[var(--brand)]">
                  {formatVES(totalVes)}
                </p>
              </div>
              <div className="text-right">
                <p className="text-[11px] font-medium text-[var(--muted-foreground)]">
                  {remainingUsd > 0.01 ? "Falta por cubrir" : "Vuelto / Cambio"}
                </p>
                <p
                  className={`text-2xl font-bold ${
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

            {/* Multi-Currency Payment Splits */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <Label>Método(s) de pago</Label>
                <Button
                  type="button"
                  size="sm"
                  variant="soft"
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
                    className="rounded-2xl border border-[var(--border)] bg-[var(--background)] p-3 space-y-2"
                  >
                    <div className="grid grid-cols-12 gap-2 items-center">
                      <div className="col-span-6">
                        <SelectNative
                          className="h-10 text-xs rounded-full"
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
                          className="h-10 text-xs rounded-full tabular-nums font-bold"
                          placeholder={pm?.currency === "VES" ? "Bs." : "$"}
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
                            className="p-1.5 text-red-500 cursor-pointer"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        )}
                      </div>
                    </div>

                    {pm?.requires_reference && (
                      <Input
                        className="h-9 text-xs rounded-full"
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

            {/* Footer Pill Buttons */}
            <div className="grid grid-cols-3 gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                disabled={isPending}
                onClick={() => submitSale("pending")}
                className="col-span-1 text-xs px-2"
              >
                <Clock className="h-3.5 w-3.5" />
                Pendiente
              </Button>
              <Button
                type="button"
                size="lg"
                disabled={isPending || remainingUsd > 0.05}
                onClick={() => submitSale("completed")}
                className="col-span-2"
              >
                <Check className="h-4 w-4" />
                {isPending ? "Procesando..." : "Confirmar venta"}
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
              Asigna al cliente para acumular historial, puntos y enviar comprobante por WhatsApp.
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
                variant="outline"
                onClick={() => setCustomerModalOpen(false)}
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

      <ReceiptModal
        open={receiptOpen}
        onOpenChange={setReceiptOpen}
        receipt={receiptData}
      />
    </div>
  );
}
