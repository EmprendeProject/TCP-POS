"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useReducer, useRef, useState, useTransition } from "react";
import {
  Check,
  EllipsisVertical,
  History,
  Lock,
  Package,
  Plus,
  RefreshCw,
  Search,
  ShoppingCart,
  Trash2,
  Wallet,
} from "lucide-react";
import { cx } from "@/lib/cx";
import { formatMoney, formatQty, formatRate, formatUSD, formatVES, uuid } from "@/lib/format";
import { Button, ButtonLink } from "@/components/ui/button";
import { Chips, SearchField } from "@/components/ui/chips";
import { EmptyState } from "@/components/ui/empty-state";
import { IconButton } from "@/components/ui/icon-button";
import { ProductThumb } from "@/components/ui/product-thumb";
import { Sheet } from "@/components/ui/sheet";
import { useToast } from "@/components/ui/toast";
import { PageHeader } from "@/components/shell/page-header";
import { useShell } from "@/components/shell/shell-context";
import { createSaleAction } from "./actions";
import {
  EMPTY_CART,
  cartReducer,
  computeRemainingStock,
  computeReservedByProductId,
  computeTotals,
  findStockBlocker,
  normalize,
  type Cart,
} from "./cart";
import { CheckoutSheet, type AppliedPayment, type Change } from "./checkout-sheet";
import type { PosData } from "./queries";
import type { ReceiptTicket } from "./receipt";
import { ReceiptActions } from "./receipt-actions";
import { SalesHistorySheet } from "./sales-history-sheet";
import { ChargeBar, TicketItems, TicketTotals } from "./ticket";
import styles from "./pos.module.css";

type Success = { number: string; totalUsd: number; totalVes: number; change: Change; ticket: ReceiptTicket };

export function PosView({
  data,
  rate,
  cashOpen,
  businessId,
  canDiscount = true,
  canOperateCash = true,
}: {
  data: PosData;
  rate: number;
  cashOpen: boolean;
  businessId: string;
  canDiscount?: boolean;
  canOperateCash?: boolean;
}) {
  const toast = useToast();
  const { info, openRate } = useShell();
  const productMap = useMemo(() => new Map(data.products.map((p) => [p.id, p])), [data.products]);
  const methodMap = useMemo(() => new Map(data.methods.map((m) => [m.id, m])), [data.methods]);

  const [cart, dispatch] = useReducer(cartReducer, EMPTY_CART);
  const [loaded, setLoaded] = useState(false);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("all");
  const [ticketOpen, setTicketOpen] = useState(false);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyVersion, setHistoryVersion] = useState(0);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [successOpen, setSuccessOpen] = useState(false);
  const [lastSale, setLastSale] = useState<Success | null>(null);
  const [submitting, startSubmit] = useTransition();
  const idempotencyKey = useRef<string | null>(null);

  // El ticket en curso sobrevive a recargas de la página.
  const storageKey = `tcp.ticket.${businessId}`;
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(storageKey);
      if (raw) {
        const saved = JSON.parse(raw) as Partial<Cart>;
        const lines = (saved.lines ?? []).filter((l) => productMap.has(l.productId) && l.qty > 0);
        dispatch({
          type: "load",
          cart: {
            lines,
            discount: canDiscount && lines.length ? Number(saved.discount) || 0 : 0,
            includeIva: Boolean(saved.includeIva),
          },
        });
      }
    } catch {
      // almacenamiento no disponible: seguimos sin persistir
    }
    setLoaded(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!loaded) return;
    try {
      if (cart.lines.length) window.localStorage.setItem(storageKey, JSON.stringify(cart));
      else window.localStorage.removeItem(storageKey);
    } catch {
      // ignorar
    }
    // Un ticket distinto es una venta distinta.
    idempotencyKey.current = null;
  }, [cart, loaded, storageKey]);

  const totals = useMemo(() => computeTotals(cart, productMap, rate), [cart, productMap, rate]);
  const qtyById = useMemo(() => new Map(cart.lines.map((l) => [l.productId, l.qty])), [cart.lines]);
  const reservedById = useMemo(() => computeReservedByProductId(cart.lines, productMap), [cart.lines, productMap]);

  const canAdd = useCallback(
    (id: string) => {
      const p = productMap.get(id);
      if (!p) return false;
      return findStockBlocker(p, reservedById) === null;
    },
    [productMap, reservedById]
  );

  const add = useCallback(
    (id: string) => {
      const p = productMap.get(id);
      if (!p) return;
      const blocker = findStockBlocker(p, reservedById);
      if (blocker) {
        if (p.isCombo) {
          toast.error(
            blocker.outOfStock
              ? `Sin stock de ${blocker.name} para armar ${p.name}`
              : `No alcanza stock de ${blocker.name} para agregar otro ${p.name}`
          );
        } else {
          toast.error(blocker.outOfStock ? `${p.name} está agotado` : `No hay más stock de ${p.name}`);
        }
        return;
      }
      dispatch({ type: "add", id });
    },
    [productMap, reservedById, toast]
  );

  const filtered = useMemo(() => {
    const q = normalize(query.trim());
    return data.products.filter(
      (p) =>
        (category === "all" || p.categoryId === category) &&
        (!q || normalize(p.name).includes(q) || normalize(p.sku ?? "").includes(q) || (p.barcode ?? "") === query.trim())
    );
  }, [data.products, category, query]);

  // Lector de código de barras / Enter en el buscador: agrega directo si hay una coincidencia clara.
  function onSearchEnter() {
    const code = query.trim();
    if (!code) return;
    const exact = data.products.find((p) => p.barcode === code || (p.sku ?? "").toLowerCase() === code.toLowerCase());
    const target = exact ?? (filtered.length === 1 ? filtered[0] : null);
    if (target) {
      add(target.id);
      setQuery("");
    }
  }

  function clearTicket() {
    dispatch({ type: "clear" });
    setOptionsOpen(false);
    setTicketOpen(false);
  }

  function startCheckout() {
    if (!cashOpen) {
      toast.error("Abre la caja para poder cobrar.");
      return;
    }
    if (rate <= 0) {
      toast.error("Configura la tasa del día antes de cobrar.");
      openRate();
      return;
    }
    if (totals.total <= 0) {
      toast.error("El total debe ser mayor a cero.");
      return;
    }
    idempotencyKey.current ??= uuid();
    setTicketOpen(false);
    setCheckoutOpen(true);
  }

  function confirmSale(payments: AppliedPayment[], change: Change) {
    const key = (idempotencyKey.current ??= uuid());
    const snapshotLines = totals.lines.map((l) => ({
      name: l.product.name,
      quantity: l.qty,
      unitPriceUsd: l.product.price,
      lineTotalUsd: l.lineTotal,
    }));
    const snapshotSubtotal = totals.subtotal;
    const snapshotDiscount = canDiscount ? totals.discount : 0;
    const snapshotPayments = payments.map((p) => {
      const m = methodMap.get(p.methodId);
      return {
        methodName: m?.name ?? "Pago",
        currency: (m?.currency ?? "USD") as "USD" | "VES",
        amountOriginal: p.amount,
        reference: p.reference ?? null,
      };
    });

    startSubmit(async () => {
      const res = await createSaleAction({
        idempotencyKey: key,
        channelId: data.channelId,
        discountUsd: snapshotDiscount,
        includeIva: cart.includeIva,
        items: totals.lines.map((l) => ({ productId: l.product.id, quantity: l.qty })),
        payments,
      });
      if (res.error || !res.sale) {
        toast.error(res.error ?? "No se pudo registrar la venta.");
        return;
      }
      const ticket: ReceiptTicket = {
        businessName: info.businessName,
        businessLogoUrl: info.businessLogoUrl,
        businessTaxId: info.businessTaxId,
        businessPhone: info.businessPhone,
        businessAddress: info.businessAddress,
        branchName: info.branchName,
        sellerName: info.userName,
        saleNumber: res.sale.number,
        createdAt: new Date().toISOString(),
        status: "completed",
        rateUsed: rate,
        subtotalUsd: snapshotSubtotal,
        discountUsd: snapshotDiscount,
        taxUsd: res.sale.taxUsd,
        totalUsd: res.sale.totalUsd,
        totalVes: res.sale.totalVes,
        items: snapshotLines,
        payments: snapshotPayments,
        change,
      };
      setCheckoutOpen(false);
      dispatch({ type: "clear" });
      setHistoryVersion((v) => v + 1);
      setLastSale({ ...res.sale, change, ticket });
      setSuccessOpen(true);
    });
  }

  const hasItems = totals.lines.length > 0;

  const chargeButton = cashOpen ? (
    <button
      type="button"
      className={cx(styles.barBtn, styles.barLime, cart.includeIva && hasItems && styles.barBtnStack)}
      onClick={startCheckout}
      disabled={!hasItems}
    >
      <span className={styles.barBtnMain}>
        Cobrar <span className="num">{formatUSD(totals.total)}</span>
      </span>
      {cart.includeIva && hasItems && <span className={styles.barBtnSub}>Con IVA 16%</span>}
    </button>
  ) : canOperateCash ? (
    <Link href="/caja" className={cx(styles.barBtn, styles.barLime)}>
      Abrir caja
    </Link>
  ) : (
    <button type="button" className={cx(styles.barBtn, styles.barLime)} disabled>
      Caja cerrada
    </button>
  );

  return (
    <div className={styles.pos}>
      <section className={styles.catalog}>
        <PageHeader
          title="Vender"
          right={
            <div className={styles.headerTools}>
              <IconButton label="Historial de ventas" onClick={() => setHistoryOpen(true)}>
                <History />
              </IconButton>
              <IconButton label="Opciones" onClick={() => setOptionsOpen(true)}>
                <EllipsisVertical />
              </IconButton>
            </div>
          }
          actions={
            <Button variant="outline" icon={<History />} onClick={() => setHistoryOpen(true)}>
              Historial
            </Button>
          }
        />

        {!cashOpen && (
          <div className={styles.banner}>
            <span className={styles.bannerIcon}>
              <Lock />
            </span>
            <div className={styles.bannerText}>
              <p className={styles.bannerTitle}>La caja está cerrada</p>
              <p className={styles.bannerSub}>
                {canOperateCash
                  ? "Puedes armar el carrito, pero necesitas abrir la caja para cobrar."
                  : "Puedes armar el carrito. Pide al cajero o gerente abrir la caja para cobrar."}
              </p>
            </div>
            {canOperateCash && (
              <ButtonLink href="/caja" size="sm">
                Abrir caja
              </ButtonLink>
            )}
          </div>
        )}

        <div className={styles.toolbar}>
          <div className={styles.searchRow}>
            <SearchField
              className={styles.searchGrow}
              value={query}
              onChange={setQuery}
              onEnter={onSearchEnter}
              placeholder="Buscar producto o código"
            />
            <button
              type="button"
              role="switch"
              aria-checked={cart.includeIva}
              className={cx(styles.ivaToggle, cart.includeIva && styles.ivaToggleActive)}
              onClick={() => dispatch({ type: "toggleIva" })}
              title={cart.includeIva ? "Mostrando monto con IVA (16%)" : "Mostrar monto con IVA (+16%)"}
            >
              <span>IVA</span>
              <span className={styles.ivaToggleBadge}>{cart.includeIva ? "+16%" : "16%"}</span>
            </button>
          </div>
          {data.categories.length > 0 && (
            <Chips
              label="Categorías"
              value={category}
              onChange={setCategory}
              options={[{ value: "all", label: "Todos" }, ...data.categories.map((c) => ({ value: c.id, label: c.name }))]}
            />
          )}
        </div>

        {data.products.length === 0 ? (
          <EmptyState
            icon={<Package />}
            title="Aún no tienes productos"
            description="Agrégalos desde Inventario para empezar a vender."
            action={
              <ButtonLink href="/inventario" icon={<Plus />}>
                Agregar productos
              </ButtonLink>
            }
          />
        ) : filtered.length === 0 ? (
          <EmptyState icon={<Search />} title="Sin resultados" description={`No encontramos “${query}”.`} />
        ) : (
          <div className={styles.grid}>
            {filtered.map((p) => {
              const qty = qtyById.get(p.id) ?? 0;
              const out = p.stock !== null && p.stock <= 0;
              const left = computeRemainingStock(p, reservedById);
              return (
                <button
                  key={p.id}
                  type="button"
                  className={cx(styles.product, out && styles.productOut, qty > 0 && styles.productInCart)}
                  onClick={() => add(p.id)}
                  aria-label={`Agregar ${p.name} al carrito`}
                >
                  <ProductThumb name={p.name} imageUrl={p.imageUrl} className={styles.productThumb} />
                  {p.isCombo && <span className={styles.comboTag}>Combo</span>}
                  <span className={styles.productName}>{p.name}</span>
                  <span className={styles.productMeta}>
                    <span className={cx(styles.productPrice, "num")}>{formatUSD(p.price)}</span>
                    {left !== null && (
                      <span
                        className={cx(
                          styles.productStock,
                          out || left <= 0 ? styles.stockOut : left <= 3 && styles.stockLow
                        )}
                      >
                        {out ? "Agotado" : `${formatQty(left)} disp.`}
                      </span>
                    )}
                  </span>
                  {qty > 0 && (
                    <span key={qty} className={styles.qtyBadge}>
                      {formatQty(qty)}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* Carrito lateral (tablet horizontal / escritorio) */}
      <aside className={styles.panel} aria-label="Carrito">
        <div className={styles.panelHead}>
          <span className={styles.ticketPill}>
            <ShoppingCart aria-hidden />
            Carrito <span>{formatQty(totals.itemCount)}</span>
          </span>
          {hasItems && <span className={cx(styles.panelVes, "num")}>{formatVES(totals.totalVes)}</span>}
        </div>
        <div className={styles.panelScroll}>
          <TicketItems
            totals={totals}
            surface="white"
            onAdd={add}
            onDec={(id) => dispatch({ type: "dec", id })}
            onRemove={(id) => dispatch({ type: "remove", id })}
            canAdd={canAdd}
          />
        </div>
        <TicketTotals
          totals={totals}
          discount={canDiscount ? cart.discount : 0}
          includeIva={cart.includeIva}
          canDiscount={canDiscount}
          onDiscount={(value) => dispatch({ type: "discount", value })}
          onToggleIva={() => dispatch({ type: "toggleIva" })}
        />
        <ChargeBar
          secondary={
            <button type="button" className={cx(styles.barBtn, styles.barLight)} onClick={clearTicket} disabled={!hasItems}>
              Vaciar
            </button>
          }
          primary={chargeButton}
        />
      </aside>

      {/* Barra inferior (móvil / tablet vertical) */}
      <ChargeBar
        className={styles.fixedBar}
        secondary={
          <button
            type="button"
            className={cx(styles.barBtn, styles.barLight)}
            onClick={() => setTicketOpen(true)}
            aria-label={`Abrir carrito (${formatQty(totals.itemCount)} productos)`}
          >
            <ShoppingCart className={styles.barIcon} aria-hidden />
            <span>Carrito</span>
            <span key={totals.itemCount} className={cx(styles.barCount, hasItems && styles.barCountBump)}>
              {formatQty(totals.itemCount)}
            </span>
          </button>
        }
        primary={chargeButton}
      />

      <Sheet
        open={ticketOpen}
        onClose={() => setTicketOpen(false)}
        tone="gray"
        headerStart={
          <span className={styles.ticketPill}>
            <ShoppingCart aria-hidden />
            Carrito <span>{formatQty(totals.itemCount)}</span>
          </span>
        }
        footer={
          <ChargeBar
            secondary={
              <button type="button" className={cx(styles.barBtn, styles.barLight)} onClick={() => setTicketOpen(false)}>
                Seguir
              </button>
            }
            primary={chargeButton}
          />
        }
      >
        <TicketItems
          totals={totals}
          surface="gray"
          onAdd={add}
          onDec={(id) => dispatch({ type: "dec", id })}
          onRemove={(id) => dispatch({ type: "remove", id })}
          canAdd={canAdd}
        />
        {hasItems && (
          <TicketTotals
            totals={totals}
            discount={canDiscount ? cart.discount : 0}
            includeIva={cart.includeIva}
            canDiscount={canDiscount}
            onDiscount={(value) => dispatch({ type: "discount", value })}
            onToggleIva={() => dispatch({ type: "toggleIva" })}
          />
        )}
      </Sheet>

      <CheckoutSheet
        open={checkoutOpen}
        onClose={() => setCheckoutOpen(false)}
        baseTotal={totals.base}
        iva={totals.iva}
        includeIva={cart.includeIva}
        onToggleIva={() => dispatch({ type: "toggleIva" })}
        total={totals.total}
        totalVes={totals.totalVes}
        rate={rate}
        itemCount={totals.itemCount}
        methods={data.methods}
        submitting={submitting}
        onConfirm={confirmSale}
      />

      <Sheet
        open={successOpen}
        onClose={() => setSuccessOpen(false)}
        footer={
          <Button block size="lg" onClick={() => setSuccessOpen(false)} autoFocus>
            Nueva venta
          </Button>
        }
      >
        {lastSale && (
          <div className={styles.success}>
            <span className={styles.successIcon}>
              <Check />
            </span>
            <p className={styles.successTitle}>¡Venta registrada!</p>
            <p className={styles.successMeta}>{lastSale.number}</p>
            <p className={cx(styles.successAmount, "num")}>{formatUSD(lastSale.totalUsd)}</p>
            <p className={cx(styles.successVes, "num")}>{formatVES(lastSale.totalVes)}</p>
            {(lastSale.change.usd > 0 || lastSale.change.ves > 0) && (
              <div className={styles.changeBox}>
                <span>Entrega de vuelto</span>
                <strong className="num">
                  {[
                    lastSale.change.usd > 0 && formatMoney(lastSale.change.usd, "USD"),
                    lastSale.change.ves > 0 && formatMoney(lastSale.change.ves, "VES"),
                  ]
                    .filter(Boolean)
                    .join(" + ")}
                </strong>
              </div>
            )}
            <ReceiptActions key={lastSale.ticket.saleNumber} ticket={lastSale.ticket} />
          </div>
        )}
      </Sheet>

      <Sheet open={optionsOpen} onClose={() => setOptionsOpen(false)} title="Opciones">
        <div className={styles.options}>
          <button
            type="button"
            className={styles.option}
            onClick={() => {
              setOptionsOpen(false);
              setHistoryOpen(true);
            }}
          >
            <span className={styles.optionIcon}>
              <History />
            </span>
            <span className={styles.optionText}>
              Historial de ventas
              <small>Ver y filtrar ventas registradas</small>
            </span>
          </button>
          <button
            type="button"
            className={styles.option}
            onClick={() => {
              setOptionsOpen(false);
              openRate();
            }}
          >
            <span className={styles.optionIcon}>
              <RefreshCw />
            </span>
            <span className={styles.optionText}>
              Tasa del día
              <small>Bs {formatRate(rate)} por dólar</small>
            </span>
          </button>
          {canOperateCash && (
            <Link href="/caja" className={styles.option} onClick={() => setOptionsOpen(false)}>
              <span className={styles.optionIcon}>
                <Wallet />
              </span>
              <span className={styles.optionText}>
                Ir a caja
                <small>{cashOpen ? "Caja abierta" : "Caja cerrada"}</small>
              </span>
            </Link>
          )}
          <button
            type="button"
            className={cx(styles.option, styles.optionDanger)}
            onClick={clearTicket}
            disabled={!hasItems}
          >
            <span className={styles.optionIcon}>
              <Trash2 />
            </span>
            <span className={styles.optionText}>
              Vaciar carrito
              <small>{hasItems ? `${formatQty(totals.itemCount)} productos` : "El carrito está vacío"}</small>
            </span>
          </button>
        </div>
      </Sheet>

      <SalesHistorySheet
        open={historyOpen}
        onClose={() => setHistoryOpen(false)}
        methods={data.methods}
        version={historyVersion}
      />
    </div>
  );
}
