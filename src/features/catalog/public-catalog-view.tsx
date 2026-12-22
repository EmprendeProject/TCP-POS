"use client";

import { useMemo, useState, useTransition } from "react";
import {
  Check,
  Copy,
  Eye,
  LayoutGrid,
  List,
  MapPin,
  MessageCircle,
  Minus,
  Package,
  Phone,
  Plus,
  Search,
  ShoppingBag,
  Store,
  Trash2,
  Truck,
} from "lucide-react";
import { cx } from "@/lib/cx";
import { formatQty, formatRate, formatUSD, formatVES, round2 } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Chips, SearchField } from "@/components/ui/chips";
import { EmptyState } from "@/components/ui/empty-state";
import { TextField } from "@/components/ui/field";
import { Pill } from "@/components/ui/pill";
import { ProductThumb } from "@/components/ui/product-thumb";
import { Sheet } from "@/components/ui/sheet";
import { useToast } from "@/components/ui/toast";
import { IVA_RATE, normalize } from "@/features/pos/cart";
import { normalizeWhatsAppPhone } from "@/features/pos/receipt";
import { submitCatalogOrderAction } from "./actions";
import {
  applyIvaPrice,
  buildWhatsAppDirectUrl,
  groupCatalogByCategory,
  type CatalogBusinessInfo,
  type CatalogConfig,
  type CatalogProduct,
} from "./config";
import styles from "./public-catalog.module.css";

type CartLine = { productId: string; qty: number };

type OrderConfirmation = {
  orderCode: string;
  totalUsd: number;
  totalVes: number;
  whatsappText: string;
  whatsappUrl: string;
  hasBusinessWhatsApp: boolean;
};

function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}

function computeReserved(lines: CartLine[], productMap: Map<string, CatalogProduct>): Map<string, number> {
  const reserved = new Map<string, number>();
  for (const line of lines) {
    const p = productMap.get(line.productId);
    if (!p) continue;
    if (p.isCombo && p.comboItems.length > 0) {
      for (const ci of p.comboItems) {
        if (ci.stock === null) continue;
        reserved.set(ci.productId, round4((reserved.get(ci.productId) ?? 0) + ci.quantity * line.qty));
      }
    } else if (p.stock !== null) {
      reserved.set(p.id, round4((reserved.get(p.id) ?? 0) + line.qty));
    }
  }
  return reserved;
}

function computeRemaining(p: CatalogProduct, reserved: Map<string, number>): number | null {
  if (p.isCombo) {
    let minLeft: number | null = null;
    for (const ci of p.comboItems) {
      if (ci.stock === null || ci.quantity <= 0) continue;
      const avail = Math.max(ci.stock - (reserved.get(ci.productId) ?? 0), 0);
      const canMake = Math.floor((avail + 1e-9) / ci.quantity);
      minLeft = minLeft === null ? canMake : Math.min(minLeft, canMake);
    }
    return minLeft;
  }
  if (p.stock === null) return null;
  return Math.max(round4(p.stock - (reserved.get(p.id) ?? 0)), 0);
}

function findBlocker(p: CatalogProduct, reserved: Map<string, number>): string | null {
  if (p.isCombo) {
    for (const ci of p.comboItems) {
      if (ci.stock === null || ci.quantity <= 0) continue;
      if ((reserved.get(ci.productId) ?? 0) + ci.quantity > ci.stock + 1e-9) {
        return ci.name;
      }
    }
    return null;
  }
  if (p.stock !== null && (reserved.get(p.id) ?? 0) + 1 > p.stock + 1e-9) {
    return p.name;
  }
  return null;
}

export function PublicCatalogView({
  business,
  config,
  products,
  categories,
  paymentMethods,
  isOwnerPreview,
}: {
  business: CatalogBusinessInfo;
  config: CatalogConfig;
  products: CatalogProduct[];
  categories: Array<{ id: string; name: string }>;
  paymentMethods: Array<{ id: string; name: string; currency: "USD" | "VES" }>;
  isOwnerPreview: boolean;
}) {
  const toast = useToast();
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("all");
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");
  const [includeIva, setIncludeIva] = useState(false);

  // Carrito del pedido del cliente
  const [lines, setLines] = useState<CartLine[]>([]);
  const [orderOpen, setOrderOpen] = useState(false);
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [deliveryType, setDeliveryType] = useState<"pickup" | "delivery">("pickup");
  const [address, setAddress] = useState("");
  const [paymentMethod, setPaymentMethod] = useState(paymentMethods[0]?.name ?? "");
  const [notes, setNotes] = useState("");
  const [formError, setFormError] = useState<string>();
  const [submitting, startSubmitting] = useTransition();
  const [confirmation, setConfirmation] = useState<OrderConfirmation | null>(null);

  const productMap = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const qtyById = useMemo(() => new Map(lines.map((l) => [l.productId, l.qty])), [lines]);
  const reserved = useMemo(() => computeReserved(lines, productMap), [lines, productMap]);
  const hasCombos = useMemo(() => products.some((p) => p.isCombo), [products]);

  const showVes = config.showPricesVes && business.rate > 0;
  const businessWaPhone = config.whatsappPhone || business.phone || "";
  const hasBusinessWhatsApp = normalizeWhatsAppPhone(businessWaPhone).length > 0;

  const filtered = useMemo(() => {
    const q = normalize(query.trim());
    return products.filter((p) => {
      if (category === "__combos__" && !p.isCombo) return false;
      if (category !== "all" && category !== "__combos__" && p.categoryId !== category) return false;
      if (!q) return true;
      return (
        normalize(p.name).includes(q) ||
        normalize(p.categoryName).includes(q) ||
        normalize(p.description ?? "").includes(q) ||
        p.comboItems.some((c) => normalize(c.name).includes(q))
      );
    });
  }, [products, query, category]);

  const groupedList = useMemo(() => groupCatalogByCategory(filtered), [filtered]);

  const totals = useMemo(() => {
    const resolved = lines
      .map((l) => {
        const product = productMap.get(l.productId);
        if (!product) return null;
        return { product, qty: l.qty, lineTotal: round2(product.priceUsd * l.qty) };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    const itemCount = resolved.reduce((s, r) => s + r.qty, 0);
    const subtotal = round2(resolved.reduce((s, r) => s + r.lineTotal, 0));
    const iva = config.showIvaOption && includeIva ? round2(subtotal * IVA_RATE) : 0;
    const total = round2(subtotal + iva);
    const totalVes = showVes ? round2(total * business.rate) : 0;
    return { resolved, itemCount, subtotal, iva, total, totalVes };
  }, [lines, productMap, includeIva, config.showIvaOption, showVes, business.rate]);

  function addItem(productId: string) {
    if (!config.allowOrders) return;
    const p = productMap.get(productId);
    if (!p) return;
    const blocker = findBlocker(p, reserved);
    if (blocker) {
      toast.error(p.isCombo ? `No alcanza stock de ${blocker} para ${p.name}` : `No hay más stock disponible de ${p.name}`);
      return;
    }
    setLines((curr) => {
      const exists = curr.some((l) => l.productId === productId);
      return exists
        ? curr.map((l) => (l.productId === productId ? { ...l, qty: l.qty + 1 } : l))
        : [...curr, { productId, qty: 1 }];
    });
  }

  function decItem(productId: string) {
    setLines((curr) =>
      curr
        .map((l) => (l.productId === productId ? { ...l, qty: l.qty - 1 } : l))
        .filter((l) => l.qty > 0)
    );
  }

  function removeItem(productId: string) {
    setLines((curr) => curr.filter((l) => l.productId !== productId));
  }

  function handleSubmitOrder() {
    if (totals.resolved.length === 0) return;
    const cleanName = customerName.trim();
    if (cleanName.length < 2) {
      setFormError("Ingresa tu nombre para identificar el pedido.");
      return;
    }
    if (deliveryType === "delivery" && address.trim().length < 5) {
      setFormError("Ingresa la dirección para el delivery.");
      return;
    }

    setFormError(undefined);
    startSubmitting(async () => {
      const res = await submitCatalogOrderAction({
        slug: business.slug,
        customerName: cleanName,
        customerPhone: customerPhone.trim() || undefined,
        deliveryType,
        address: deliveryType === "delivery" ? address.trim() : undefined,
        paymentMethod: paymentMethod || undefined,
        notes: notes.trim() || undefined,
        includeIva: config.showIvaOption && includeIva,
        items: totals.resolved.map((r) => ({ productId: r.product.id, quantity: r.qty })),
      });

      if (res.error || !res.order) {
        setFormError(res.error ?? "No se pudo enviar tu pedido.");
        return;
      }

      setConfirmation(res.order);
      setLines([]);
      if (res.order.hasBusinessWhatsApp) {
        window.open(res.order.whatsappUrl, "_blank", "noopener,noreferrer");
      }
    });
  }

  async function copyOrderSummary() {
    if (!confirmation) return;
    try {
      await navigator.clipboard.writeText(confirmation.whatsappText);
      toast.success("Resumen del pedido copiado.");
    } catch {
      toast.error("No se pudo copiar el resumen.");
    }
  }

  const categoryOptions = [
    { value: "all", label: "Todos" },
    ...(hasCombos ? [{ value: "__combos__", label: "Combos" }] : []),
    ...categories.map((c) => ({ value: c.id, label: c.name })),
  ];

  return (
    <div className={styles.page}>
      {isOwnerPreview && (
        <div className={styles.previewBanner}>
          <Eye aria-hidden />
          <span>Vista previa · Tu catálogo está pausado. Actívalo desde Catálogo en el POS para compartirlo.</span>
        </div>
      )}

      <div className={styles.container}>
        <header className={styles.hero}>
          <div className={styles.heroBrand}>
            {business.logoUrl ? (
              <span className={styles.heroLogo}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={business.logoUrl} alt={business.name} />
              </span>
            ) : (
              <span className={styles.heroMark}>
                <Store aria-hidden />
              </span>
            )}
            <div className={styles.heroText}>
              <h1>{business.name}</h1>
              {config.welcomeMessage && <p className={styles.heroWelcome}>{config.welcomeMessage}</p>}
              <div className={styles.heroMeta}>
                {business.address && (
                  <span>
                    <MapPin aria-hidden />
                    {business.address}
                  </span>
                )}
                {businessWaPhone && (
                  <span>
                    <Phone aria-hidden />
                    {businessWaPhone}
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className={styles.heroBadges}>
            {showVes && (
              <span className={cx(styles.ratePill, "num")}>
                Tasa Bs {formatRate(business.rate)} / $
              </span>
            )}
            {hasBusinessWhatsApp && (
              <a
                href={buildWhatsAppDirectUrl(businessWaPhone, `Hola ${business.name}, tengo una consulta sobre el catálogo.`)}
                target="_blank"
                rel="noopener noreferrer"
                className={styles.waDirect}
              >
                <MessageCircle aria-hidden />
                WhatsApp
              </a>
            )}
          </div>
        </header>

        <div className={styles.toolbar}>
          <div className={styles.searchRow}>
            <SearchField
              className={styles.searchGrow}
              value={query}
              onChange={setQuery}
              placeholder="Buscar producto o combo…"
            />
            {config.showIvaOption && (
              <button
                type="button"
                role="switch"
                aria-checked={includeIva}
                className={cx(styles.ivaBtn, includeIva && styles.ivaBtnActive)}
                onClick={() => setIncludeIva((v) => !v)}
              >
                <span>IVA</span>
                <span className={styles.ivaBadge}>{includeIva ? "+16%" : "16%"}</span>
              </button>
            )}
            <div className={styles.viewSeg} role="radiogroup" aria-label="Modo de vista">
              <button
                type="button"
                role="radio"
                aria-checked={viewMode === "grid"}
                aria-label="Vista en tarjetas"
                className={cx(styles.viewBtn, viewMode === "grid" && styles.viewBtnActive)}
                onClick={() => setViewMode("grid")}
              >
                <LayoutGrid aria-hidden />
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={viewMode === "list"}
                aria-label="Vista en lista de precios"
                className={cx(styles.viewBtn, viewMode === "list" && styles.viewBtnActive)}
                onClick={() => setViewMode("list")}
              >
                <List aria-hidden />
              </button>
            </div>
          </div>

          {categoryOptions.length > 1 && (
            <Chips label="Categorías" value={category} onChange={setCategory} options={categoryOptions} />
          )}
        </div>

        {products.length === 0 ? (
          <EmptyState
            icon={<Package />}
            title="Catálogo en preparación"
            description="Pronto verás los productos disponibles de este negocio."
          />
        ) : filtered.length === 0 ? (
          <EmptyState
            icon={<Search />}
            title="Sin resultados"
            description={`No encontramos “${query.trim()}”. Prueba con otra búsqueda o categoría.`}
          />
        ) : viewMode === "grid" ? (
          <div className={styles.grid}>
            {filtered.map((p) => {
              const qty = qtyById.get(p.id) ?? 0;
              const left = computeRemaining(p, reserved);
              const soldOut = p.stock !== null && p.stock <= 0;
              const cantAddMore = left !== null && left <= 0;
              const usd = applyIvaPrice(p.priceUsd, config.showIvaOption && includeIva);
              const ves = showVes ? round2(usd * business.rate) : null;
              const detail =
                p.isCombo && p.comboItems.length > 0
                  ? p.comboItems.map((c) => `${formatQty(c.quantity)}× ${c.name}`).join(" · ")
                  : p.description;

              return (
                <article key={p.id} className={cx(styles.card, soldOut && styles.cardOut, qty > 0 && styles.cardActive)}>
                  <div className={styles.cardMedia}>
                    <ProductThumb name={p.name} imageUrl={p.imageUrl} className={styles.cardThumb} />
                    {p.isCombo && <span className={styles.comboTag}>Combo</span>}
                    {qty > 0 && <span className={styles.qtyTag}>{formatQty(qty)}</span>}
                  </div>
                  <div className={styles.cardBody}>
                    <h2 className={styles.cardName}>{p.name}</h2>
                    {detail && <p className={styles.cardDesc}>{detail}</p>}
                    <div className={styles.cardPrices}>
                      <strong className="num">{formatUSD(usd)}</strong>
                      {ves !== null && <span className="num">{formatVES(ves)}</span>}
                    </div>
                  </div>
                  {config.allowOrders && (
                    <div className={styles.cardFoot}>
                      {soldOut ? (
                        <span className={styles.soldOutLabel}>Agotado</span>
                      ) : qty === 0 ? (
                        <button
                          type="button"
                          className={styles.addBtn}
                          onClick={() => addItem(p.id)}
                          disabled={cantAddMore}
                        >
                          <Plus aria-hidden />
                          {cantAddMore ? "Sin stock" : "Agregar"}
                        </button>
                      ) : (
                        <div className={styles.stepper}>
                          <button type="button" onClick={() => decItem(p.id)} aria-label={`Quitar uno de ${p.name}`}>
                            <Minus />
                          </button>
                          <span className="num">{formatQty(qty)}</span>
                          <button
                            type="button"
                            onClick={() => addItem(p.id)}
                            disabled={cantAddMore}
                            aria-label={`Sumar uno de ${p.name}`}
                          >
                            <Plus />
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        ) : (
          <div className={styles.listGroups}>
            {groupedList.map((group) => (
              <section key={group.category} className={styles.listGroup}>
                <header className={styles.listGroupHead}>
                  <h2>{group.category}</h2>
                  <span>{group.items.length}</span>
                </header>
                <ul className={styles.priceList}>
                  {group.items.map((p) => {
                    const qty = qtyById.get(p.id) ?? 0;
                    const left = computeRemaining(p, reserved);
                    const soldOut = p.stock !== null && p.stock <= 0;
                    const cantAddMore = left !== null && left <= 0;
                    const usd = applyIvaPrice(p.priceUsd, config.showIvaOption && includeIva);
                    const ves = showVes ? round2(usd * business.rate) : null;
                    const detail =
                      p.isCombo && p.comboItems.length > 0
                        ? p.comboItems.map((c) => `${formatQty(c.quantity)}× ${c.name}`).join(" · ")
                        : p.description;

                    return (
                      <li key={p.id} className={cx(styles.listRow, soldOut && styles.cardOut)}>
                        <ProductThumb name={p.name} imageUrl={p.imageUrl} size={46} />
                        <div className={styles.listRowMain}>
                          <div className={styles.listRowTitle}>
                            {p.isCombo && <Pill tone="blue">Combo</Pill>}
                            <span>{p.name}</span>
                            {soldOut && <Pill tone="coral">Agotado</Pill>}
                          </div>
                          {detail && <p className={styles.listRowSub}>{detail}</p>}
                          <div className={styles.listRowPrices}>
                            <strong className="num">{formatUSD(usd)}</strong>
                            {ves !== null && <span className="num">{formatVES(ves)}</span>}
                          </div>
                        </div>

                        {config.allowOrders && !soldOut && (
                          <div className={styles.listRowAction}>
                            {qty === 0 ? (
                              <button
                                type="button"
                                className={styles.listAddBtn}
                                onClick={() => addItem(p.id)}
                                disabled={cantAddMore}
                                aria-label={`Agregar ${p.name}`}
                              >
                                <Plus />
                              </button>
                            ) : (
                              <div className={styles.stepperCompact}>
                                <button type="button" onClick={() => decItem(p.id)} aria-label={`Quitar ${p.name}`}>
                                  <Minus />
                                </button>
                                <span className="num">{formatQty(qty)}</span>
                                <button
                                  type="button"
                                  onClick={() => addItem(p.id)}
                                  disabled={cantAddMore}
                                  aria-label={`Sumar ${p.name}`}
                                >
                                  <Plus />
                                </button>
                              </div>
                            )}
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))}
          </div>
        )}

        <footer className={styles.footer}>
          <span>{business.name}</span>
          <span>Catálogo impulsado por TCP POS</span>
        </footer>
      </div>

      {/* Barra flotante de pedido */}
      {config.allowOrders && totals.itemCount > 0 && (
        <div className={styles.orderBar}>
          <div className={styles.orderBarInfo}>
            <span className={styles.orderBarCount}>
              <ShoppingBag aria-hidden />
              {formatQty(totals.itemCount)}
            </span>
            <div className={styles.orderBarTotal}>
              <strong className="num">{formatUSD(totals.total)}</strong>
              {showVes && <span className="num">{formatVES(totals.totalVes)}</span>}
            </div>
          </div>
          <button
            type="button"
            className={styles.orderBarCta}
            onClick={() => {
              setConfirmation(null);
              setFormError(undefined);
              setOrderOpen(true);
            }}
          >
            Hacer pedido
          </button>
        </div>
      )}

      {/* Hoja de pedido y envío por WhatsApp */}
      <Sheet
        open={orderOpen}
        onClose={() => setOrderOpen(false)}
        dismissible={!submitting}
        size="lg"
        title={confirmation ? "¡Pedido registrado!" : "Tu pedido"}
        description={
          confirmation
            ? `${business.name} · Código ${confirmation.orderCode}`
            : `${totals.itemCount} ${totals.itemCount === 1 ? "producto" : "productos"} · ${business.name}`
        }
        footer={
          confirmation ? (
            <Button block size="lg" onClick={() => setOrderOpen(false)}>
              Seguir viendo el catálogo
            </Button>
          ) : totals.resolved.length > 0 ? (
            <Button
              block
              size="lg"
              variant="lime"
              icon={hasBusinessWhatsApp ? <MessageCircle /> : <Check />}
              loading={submitting}
              onClick={handleSubmitOrder}
            >
              {hasBusinessWhatsApp ? "Enviar pedido por WhatsApp" : "Confirmar pedido"}
            </Button>
          ) : undefined
        }
      >
        {confirmation ? (
          <div className={styles.confirmBox}>
            <span className={styles.confirmIcon}>
              <Check />
            </span>
            <p className={styles.confirmCode}>{confirmation.orderCode}</p>
            <p className={cx(styles.confirmAmount, "num")}>{formatUSD(confirmation.totalUsd)}</p>
            {showVes && confirmation.totalVes > 0 && (
              <p className={cx(styles.confirmVes, "num")}>{formatVES(confirmation.totalVes)}</p>
            )}
            <p className={styles.confirmHint}>
              {confirmation.hasBusinessWhatsApp
                ? "Tu pedido quedó registrado. Si WhatsApp no se abrió automáticamente, pulsa el botón de abajo para enviarlo."
                : "Tu pedido quedó registrado en la tienda. También puedes copiar el resumen si deseas enviarlo."}
            </p>
            <div className={styles.confirmActions}>
              {confirmation.hasBusinessWhatsApp && (
                <Button
                  variant="dark"
                  block
                  size="lg"
                  icon={<MessageCircle />}
                  onClick={() => window.open(confirmation.whatsappUrl, "_blank", "noopener,noreferrer")}
                >
                  Abrir WhatsApp con mi pedido
                </Button>
              )}
              <Button variant="outline" block icon={<Copy />} onClick={copyOrderSummary}>
                Copiar resumen del pedido
              </Button>
            </div>
          </div>
        ) : totals.resolved.length === 0 ? (
          <EmptyState
            compact
            icon={<ShoppingBag />}
            title="Tu pedido está vacío"
            description="Agrega productos del catálogo para armar tu pedido."
          />
        ) : (
          <div className={styles.sheetBody}>
            <ul className={styles.cartList}>
              {totals.resolved.map(({ product, qty, lineTotal }) => {
                const left = computeRemaining(product, reserved);
                return (
                  <li key={product.id} className={styles.cartRow}>
                    <ProductThumb name={product.name} imageUrl={product.imageUrl} size={46} />
                    <div className={styles.cartRowMain}>
                      <p className={styles.cartRowName}>{product.name}</p>
                      <p className={cx(styles.cartRowSub, "num")}>
                        {formatUSD(product.priceUsd)} c/u · <strong>{formatUSD(lineTotal)}</strong>
                      </p>
                    </div>
                    <div className={styles.stepperCompact}>
                      <button type="button" onClick={() => decItem(product.id)} aria-label={`Quitar ${product.name}`}>
                        <Minus />
                      </button>
                      <span className="num">{formatQty(qty)}</span>
                      <button
                        type="button"
                        onClick={() => addItem(product.id)}
                        disabled={left !== null && left <= 0}
                        aria-label={`Sumar ${product.name}`}
                      >
                        <Plus />
                      </button>
                    </div>
                    <button
                      type="button"
                      className={styles.cartRemove}
                      onClick={() => removeItem(product.id)}
                      aria-label={`Eliminar ${product.name}`}
                    >
                      <Trash2 />
                    </button>
                  </li>
                );
              })}
            </ul>

            <div className={styles.totalsBox}>
              <div className={styles.totalLine}>
                <span>Subtotal</span>
                <span className="num">{formatUSD(totals.subtotal)}</span>
              </div>
              {config.showIvaOption && (
                <div className={styles.totalLine}>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={includeIva}
                    className={cx(styles.sheetIvaBtn, includeIva && styles.sheetIvaBtnActive)}
                    onClick={() => setIncludeIva((v) => !v)}
                  >
                    <span>IVA 16%</span>
                    <small>{includeIva ? "Incluido" : "Sin IVA"}</small>
                  </button>
                  <span className="num">{includeIva ? `+${formatUSD(totals.iva)}` : formatUSD(0)}</span>
                </div>
              )}
              <div className={cx(styles.totalLine, styles.totalGrand)}>
                <span>Total</span>
                <div className={styles.totalGrandVal}>
                  <strong className="num">{formatUSD(totals.total)}</strong>
                  {showVes && <small className="num">{formatVES(totals.totalVes)}</small>}
                </div>
              </div>
            </div>

            <div className={styles.customerForm}>
              <p className={styles.formSection}>Tus datos para el pedido</p>
              <TextField
                label="Tu nombre"
                placeholder="Ej. María Pérez"
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                maxLength={100}
              />
              <TextField
                label="Tu teléfono / WhatsApp (opcional)"
                placeholder="Ej. 0412-1234567"
                value={customerPhone}
                onChange={(e) => setCustomerPhone(e.target.value)}
                maxLength={30}
              />

              <div>
                <p className={styles.fieldLabel}>Tipo de entrega</p>
                <div className={styles.deliverySeg} role="radiogroup" aria-label="Tipo de entrega">
                  <button
                    type="button"
                    role="radio"
                    aria-checked={deliveryType === "pickup"}
                    className={cx(styles.deliveryBtn, deliveryType === "pickup" && styles.deliveryBtnActive)}
                    onClick={() => setDeliveryType("pickup")}
                  >
                    <Package aria-hidden />
                    Retiro en tienda
                  </button>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={deliveryType === "delivery"}
                    className={cx(styles.deliveryBtn, deliveryType === "delivery" && styles.deliveryBtnActive)}
                    onClick={() => setDeliveryType("delivery")}
                  >
                    <Truck aria-hidden />
                    Delivery
                  </button>
                </div>
              </div>

              {deliveryType === "delivery" && (
                <TextField
                  label="Dirección de entrega"
                  placeholder="Urbanización, calle, casa / referencia"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  maxLength={240}
                />
              )}

              {paymentMethods.length > 0 && (
                <div>
                  <p className={styles.fieldLabel}>¿Cómo prefieres pagar?</p>
                  <div className={styles.payPills}>
                    {paymentMethods.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        className={cx(styles.payPill, paymentMethod === m.name && styles.payPillActive)}
                        onClick={() => setPaymentMethod(m.name)}
                      >
                        {m.name}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <TextField
                label="Nota adicional (opcional)"
                placeholder="Ej. Sin cebolla, punto de referencia…"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                maxLength={300}
              />

              {formError && <p className={styles.error}>{formError}</p>}
            </div>
          </div>
        )}
      </Sheet>
    </div>
  );
}
