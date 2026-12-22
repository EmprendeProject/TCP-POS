"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  Check,
  Copy,
  ExternalLink,
  FileText,
  Globe,
  LayoutGrid,
  List,
  MapPin,
  MessageCircle,
  Package,
  Printer,
  ShoppingBag,
  ShoppingCart,
  Store,
  Truck,
  X,
} from "lucide-react";
import { cx } from "@/lib/cx";
import { formatDay, formatQty, formatRate, formatTime, formatUSD, formatVES, round2 } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Chips } from "@/components/ui/chips";
import { EmptyState } from "@/components/ui/empty-state";
import { TextField } from "@/components/ui/field";
import { Pill, type PillTone } from "@/components/ui/pill";
import { ProductThumb } from "@/components/ui/product-thumb";
import { useToast } from "@/components/ui/toast";
import { PageHeader } from "@/components/shell/page-header";
import { normalizeWhatsAppPhone } from "@/features/pos/receipt";
import { updateCatalogConfigAction, updateCatalogOrderStatusAction } from "./actions";
import {
  applyIvaPrice,
  buildPriceListWhatsAppText,
  buildWhatsAppDirectUrl,
  groupCatalogByCategory,
  printCatalogDocument,
  type CatalogConfig,
  type CatalogOrder,
  type CatalogOrderStatus,
} from "./config";
import type { CatalogAdminData } from "./queries";
import styles from "./catalog-admin.module.css";

type Tab = "online" | "pricelist" | "orders";
type OrderFilter = "pending" | "completed" | "all";

const ORDER_STATUS_META: Record<CatalogOrderStatus, { label: string; tone: PillTone }> = {
  pending: { label: "Pendiente", tone: "amber" },
  completed: { label: "Atendido", tone: "green" },
  cancelled: { label: "Cancelado", tone: "coral" },
};

export function CatalogAdminView({
  data,
  canConfigure,
  canEditSlug,
  canSell,
}: {
  data: CatalogAdminData;
  canConfigure: boolean;
  canEditSlug: boolean;
  canSell: boolean;
}) {
  const router = useRouter();
  const toast = useToast();

  const pendingOrdersCount = useMemo(
    () => data.orders.filter((o) => o.status === "pending").length,
    [data.orders]
  );

  const [tab, setTab] = useState<Tab>("online");
  const [origin, setOrigin] = useState("");
  const [copiedLink, setCopiedLink] = useState(false);

  // Configuración del catálogo público
  const [slug, setSlug] = useState(data.business.slug);
  const [liveSlug, setLiveSlug] = useState(data.business.slug);
  const [config, setConfig] = useState<CatalogConfig>(data.config);
  const [savingConfig, startSavingConfig] = useTransition();
  const [configError, setConfigError] = useState<string>();

  // Opciones de lista de precios / PDF
  const [exportFormat, setExportFormat] = useState<"visual" | "list">("list");
  const [onlyAvailable, setOnlyAvailable] = useState(true);
  const [showVes, setShowVes] = useState(data.business.rate > 0);
  const [includeIva, setIncludeIva] = useState(false);
  const [includeCombosExport, setIncludeCombosExport] = useState(true);
  const [showPhotos, setShowPhotos] = useState(true);
  const [selectedCategoryIds, setSelectedCategoryIds] = useState<string[]>([]);

  // Bandeja de pedidos
  const [orderFilter, setOrderFilter] = useState<OrderFilter>("pending");
  const [updatingOrderId, setUpdatingOrderId] = useState<string | null>(null);
  const [, startOrderTransition] = useTransition();

  useEffect(() => {
    setOrigin(window.location.origin);
  }, []);

  const catalogPath = `/catalogo/${liveSlug}`;
  const catalogUrl = origin ? `${origin}${catalogPath}` : catalogPath;
  const productById = useMemo(() => new Map(data.products.map((p) => [p.id, p])), [data.products]);

  const combosCount = useMemo(() => data.products.filter((p) => p.isCombo).length, [data.products]);
  const publicVisibleCount = useMemo(() => {
    return data.products.filter((p) => {
      if (!config.includeCombos && p.isCombo) return false;
      if (config.hideOutOfStock && p.stock !== null && p.stock <= 0) return false;
      return true;
    }).length;
  }, [data.products, config.includeCombos, config.hideOutOfStock]);

  // Productos filtrados para Lista de Precios / PDF
  const exportProducts = useMemo(() => {
    return data.products.filter((p) => {
      if (!includeCombosExport && p.isCombo) return false;
      if (onlyAvailable && p.stock !== null && p.stock <= 0) return false;
      if (selectedCategoryIds.length > 0) {
        const key = p.categoryId ?? "__none__";
        if (!selectedCategoryIds.includes(key)) return false;
      }
      return true;
    });
  }, [data.products, includeCombosExport, onlyAvailable, selectedCategoryIds]);

  const exportGroups = useMemo(() => groupCatalogByCategory(exportProducts), [exportProducts]);

  const filteredOrders = useMemo(() => {
    if (orderFilter === "all") return data.orders;
    return data.orders.filter((o) => o.status === orderFilter);
  }, [data.orders, orderFilter]);

  async function copyCatalogLink() {
    try {
      await navigator.clipboard.writeText(catalogUrl);
      setCopiedLink(true);
      toast.success("Enlace del catálogo copiado.");
      window.setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      toast.error("No se pudo copiar el enlace.");
    }
  }

  function shareCatalogLinkOnWhatsApp() {
    const text = [
      `¡Hola! Mira nuestro catálogo actualizado de *${data.business.name}* y haz tu pedido directo desde aquí:`,
      catalogUrl,
    ].join("\n");
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, "_blank", "noopener,noreferrer");
  }

  function saveConfig(nextConfig: CatalogConfig = config, nextSlug: string = slug) {
    setConfigError(undefined);
    startSavingConfig(async () => {
      const res = await updateCatalogConfigAction({
        ...nextConfig,
        slug: canEditSlug ? nextSlug : undefined,
      });
      if (res.error) {
        setConfigError(res.error);
        toast.error(res.error);
        return;
      }
      if (res.slug) {
        setLiveSlug(res.slug);
        setSlug(res.slug);
      }
      toast.success(nextConfig.enabled ? "Catálogo guardado y activo." : "Configuración del catálogo guardada.");
      router.refresh();
    });
  }

  function toggleEnabledQuick() {
    if (!canConfigure || savingConfig) return;
    const next = { ...config, enabled: !config.enabled };
    setConfig(next);
    saveConfig(next, liveSlug);
  }

  function toggleCategoryFilter(catId: string) {
    setSelectedCategoryIds((prev) =>
      prev.includes(catId) ? prev.filter((id) => id !== catId) : [...prev, catId]
    );
  }

  function handlePrintPriceList() {
    if (exportProducts.length === 0) {
      toast.error("No hay productos con los filtros seleccionados.");
      return;
    }
    printCatalogDocument(data.business, exportProducts, {
      format: exportFormat,
      showVes: showVes && data.business.rate > 0,
      includeIva,
      showPhotos,
      catalogUrl: config.enabled ? catalogUrl : undefined,
    });
  }

  async function handleCopyPriceListWhatsApp() {
    if (exportProducts.length === 0) {
      toast.error("No hay productos con los filtros seleccionados.");
      return;
    }
    const text = buildPriceListWhatsAppText(data.business, exportProducts, {
      showVes: showVes && data.business.rate > 0,
      includeIva,
      catalogUrl: config.enabled ? catalogUrl : undefined,
    });
    try {
      await navigator.clipboard.writeText(text);
      toast.success(`Lista de ${exportProducts.length} productos copiada para WhatsApp.`);
    } catch {
      toast.error("No se pudo copiar al portapapeles.");
    }
  }

  async function handleSendPriceListWhatsApp() {
    if (exportProducts.length === 0) {
      toast.error("No hay productos con los filtros seleccionados.");
      return;
    }
    const text = buildPriceListWhatsAppText(data.business, exportProducts, {
      showVes: showVes && data.business.rate > 0,
      includeIva,
      catalogUrl: config.enabled ? catalogUrl : undefined,
    });
    if (text.length > 3600) {
      try {
        await navigator.clipboard.writeText(text);
        toast.info("La lista es larga: la copiamos al portapapeles para que la pegues directo en WhatsApp.");
      } catch {
        toast.error("La lista es muy larga para enviarla por enlace. Filtra por categoría o exporta en PDF.");
      }
      return;
    }
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, "_blank", "noopener,noreferrer");
  }

  function handleLoadOrderIntoPos(order: CatalogOrder) {
    const validLines = order.items
      .filter((it) => productById.has(it.productId) && it.quantity > 0)
      .map((it) => ({ productId: it.productId, qty: it.quantity }));

    if (validLines.length === 0) {
      toast.error("Los productos de este pedido ya no están disponibles en el inventario.");
      return;
    }

    try {
      const storageKey = `tcp.ticket.${data.business.id}`;
      window.localStorage.setItem(
        storageKey,
        JSON.stringify({
          lines: validLines,
          discount: 0,
          includeIva: order.includeIva,
        })
      );
      toast.success(`Pedido ${order.orderCode} cargado en Vender.`);
      router.push("/vender");
    } catch {
      toast.error("No se pudo cargar el pedido en el carrito.");
    }
  }

  function handleChangeOrderStatus(order: CatalogOrder, status: CatalogOrderStatus) {
    setUpdatingOrderId(order.id);
    startOrderTransition(async () => {
      const res = await updateCatalogOrderStatusAction({ id: order.id, status });
      setUpdatingOrderId(null);
      if (res.error) {
        toast.error(res.error);
        return;
      }
      toast.success(
        status === "completed"
          ? `Pedido ${order.orderCode} marcado como atendido.`
          : status === "cancelled"
            ? `Pedido ${order.orderCode} cancelado.`
            : `Pedido ${order.orderCode} devuelto a pendientes.`
      );
      router.refresh();
    });
  }

  function replyOrderOnWhatsApp(order: CatalogOrder) {
    if (!order.customerPhone) return;
    const text = `Hola ${order.customerName}, recibimos tu pedido *${order.orderCode}* en *${data.business.name}* por *${formatUSD(order.totalUsd)}*. ¡Enseguida te confirmamos!`;
    window.open(buildWhatsAppDirectUrl(order.customerPhone, text), "_blank", "noopener,noreferrer");
  }

  const hasValidWhatsApp = normalizeWhatsAppPhone(config.whatsappPhone || data.business.phone || "").length > 0;

  return (
    <>
      <PageHeader
        title="Catálogo"
        actions={
          <Button
            variant="outline"
            icon={<ExternalLink />}
            onClick={() => window.open(catalogPath, "_blank", "noopener,noreferrer")}
          >
            Abrir catálogo
          </Button>
        }
      />

      <div className={styles.tabs}>
        <Chips<Tab>
          label="Secciones del catálogo"
          value={tab}
          onChange={setTab}
          options={[
            { value: "online", label: "Catálogo online" },
            { value: "pricelist", label: "Lista de precios", count: data.products.length },
            { value: "orders", label: "Pedidos", count: pendingOrdersCount > 0 ? pendingOrdersCount : undefined },
          ]}
        />
      </div>

      {/* ==================== TAB 1: CATÁLOGO ONLINE ==================== */}
      {tab === "online" && (
        <div className={styles.stack}>
          <section className={styles.hero}>
            <div className={styles.heroTop}>
              <div className={styles.heroTitleWrap}>
                <span className={styles.heroIcon}>
                  <Store aria-hidden />
                </span>
                <div>
                  <div className={styles.heroHeading}>
                    <h2>Tu catálogo público y pedidos</h2>
                    <Pill tone={config.enabled ? "lime" : "neutral"} dot>
                      {config.enabled ? "Activo" : "Pausado"}
                    </Pill>
                  </div>
                  <p className={styles.heroSub}>
                    Sincronizado en vivo con tu inventario, combos y tasa del día ({data.business.rate > 0 ? `Bs ${formatRate(data.business.rate)}` : "sin tasa"}).
                  </p>
                </div>
              </div>

              {canConfigure && (
                <button
                  type="button"
                  role="switch"
                  aria-checked={config.enabled}
                  className={cx(styles.heroSwitch, config.enabled && styles.heroSwitchOn)}
                  onClick={toggleEnabledQuick}
                  disabled={savingConfig}
                >
                  <span className={styles.heroSwitchTrack} aria-hidden>
                    <span className={styles.heroSwitchThumb} />
                  </span>
                  <span>{config.enabled ? "Publicado" : "Publicar"}</span>
                </button>
              )}
            </div>

            <div className={styles.linkBar}>
              <span className={styles.linkIcon}>
                <Globe aria-hidden />
              </span>
              <span className={styles.linkText}>{catalogUrl}</span>
              <button type="button" className={styles.linkCopy} onClick={copyCatalogLink}>
                {copiedLink ? <Check aria-hidden /> : <Copy aria-hidden />}
                {copiedLink ? "Copiado" : "Copiar"}
              </button>
            </div>

            <div className={styles.heroActions}>
              <Button variant="lime" icon={<MessageCircle />} onClick={shareCatalogLinkOnWhatsApp}>
                Compartir por WhatsApp
              </Button>
              <Button
                variant="outline"
                className={styles.heroOutline}
                icon={<ExternalLink />}
                onClick={() => window.open(catalogPath, "_blank", "noopener,noreferrer")}
              >
                {config.enabled ? "Abrir catálogo" : "Ver vista previa"}
              </Button>
            </div>

            <div className={styles.heroStats}>
              <span>{publicVisibleCount} visibles</span>
              <span>{combosCount} combos</span>
              <span>{hasValidWhatsApp ? `WhatsApp: ${config.whatsappPhone || data.business.phone}` : "Sin WhatsApp asignado"}</span>
            </div>
          </section>

          {!data.publicSupported && (
            <p className={styles.warnBox}>
              Para que clientes sin cuenta puedan abrir el enlace público, asegúrate de tener configurada la variable de entorno <code>SUPABASE_SECRET_KEY</code> en el servidor.
            </p>
          )}

          {canConfigure && (
            <section className={styles.card}>
              <div className={styles.cardHead}>
                <h3>Configuración del catálogo</h3>
                <p>Personaliza qué ven tus clientes y a qué WhatsApp llegan los pedidos.</p>
              </div>

              <div className={styles.form}>
                {canEditSlug && (
                  <TextField
                    label="Enlace del catálogo"
                    prefix="/catalogo/"
                    value={slug}
                    onChange={(e) =>
                      setSlug(
                        e.target.value
                          .toLowerCase()
                          .replace(/[^a-z0-9-]+/g, "-")
                          .replace(/-{2,}/g, "-")
                      )
                    }
                    placeholder="tu-combo-perrero"
                    hint="Solo letras minúsculas, números y guiones."
                  />
                )}

                <TextField
                  label="WhatsApp para recibir pedidos"
                  placeholder="Ej. 0412-1234567"
                  value={config.whatsappPhone}
                  onChange={(e) => setConfig((c) => ({ ...c, whatsappPhone: e.target.value }))}
                  hint="Acepta formato venezolano (0412…) o internacional (+58…)."
                />

                <TextField
                  label="Mensaje de bienvenida"
                  placeholder="Ej. ¡Bienvenido! Arma tu pedido y te lo enviamos rápido."
                  value={config.welcomeMessage}
                  onChange={(e) => setConfig((c) => ({ ...c, welcomeMessage: e.target.value }))}
                  maxLength={240}
                />

                <div className={styles.toggleList}>
                  <ConfigToggle
                    title="Permitir armar pedidos"
                    description="Los clientes pueden agregar productos al carrito y enviarte su pedido."
                    checked={config.allowOrders}
                    onChange={(v) => setConfig((c) => ({ ...c, allowOrders: v }))}
                  />
                  <ConfigToggle
                    title="Mostrar precios en Bolívares (Bs)"
                    description="Convierte automáticamente cada producto a la tasa activa del POS."
                    checked={config.showPricesVes}
                    onChange={(v) => setConfig((c) => ({ ...c, showPricesVes: v }))}
                  />
                  <ConfigToggle
                    title="Botón de IVA (+16%) para clientes"
                    description="Permite al cliente alternar precios sin IVA y con IVA 16%."
                    checked={config.showIvaOption}
                    onChange={(v) => setConfig((c) => ({ ...c, showIvaOption: v }))}
                  />
                  <ConfigToggle
                    title="Ocultar productos agotados"
                    description="Oculta automáticamente productos en 0 y combos sin ingredientes disponibles."
                    checked={config.hideOutOfStock}
                    onChange={(v) => setConfig((c) => ({ ...c, hideOutOfStock: v }))}
                  />
                  <ConfigToggle
                    title="Incluir combos"
                    description="Muestra tus combos con el detalle de los productos que contienen."
                    checked={config.includeCombos}
                    onChange={(v) => setConfig((c) => ({ ...c, includeCombos: v }))}
                  />
                </div>

                {configError && <p className={styles.error}>{configError}</p>}

                <div className={styles.formFooter}>
                  <Button size="lg" loading={savingConfig} onClick={() => saveConfig(config, slug)}>
                    Guardar configuración
                  </Button>
                </div>
              </div>
            </section>
          )}
        </div>
      )}

      {/* ==================== TAB 2: LISTA DE PRECIOS / PDF ==================== */}
      {tab === "pricelist" && (
        <div className={styles.stack}>
          <section className={styles.card}>
            <div className={styles.exportTop}>
              <div className={styles.seg} role="radiogroup" aria-label="Formato del documento">
                <button
                  type="button"
                  role="radio"
                  aria-checked={exportFormat === "list"}
                  className={cx(styles.segBtn, exportFormat === "list" && styles.segBtnActive)}
                  onClick={() => setExportFormat("list")}
                >
                  <List aria-hidden />
                  Lista de precios
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={exportFormat === "visual"}
                  className={cx(styles.segBtn, exportFormat === "visual" && styles.segBtnActive)}
                  onClick={() => setExportFormat("visual")}
                >
                  <LayoutGrid aria-hidden />
                  Catálogo visual
                </button>
              </div>

              <div className={styles.exportActions}>
                <Button variant="lime" icon={<Printer />} onClick={handlePrintPriceList}>
                  Imprimir / PDF
                </Button>
                <Button variant="outline" icon={<Copy />} onClick={handleCopyPriceListWhatsApp}>
                  Copiar texto
                </Button>
                <Button variant="dark" icon={<MessageCircle />} onClick={handleSendPriceListWhatsApp}>
                  WhatsApp
                </Button>
              </div>
            </div>

            <div className={styles.filterPills}>
              <FilterPill active={onlyAvailable} onClick={() => setOnlyAvailable((v) => !v)}>
                Solo disponibles
              </FilterPill>
              {data.business.rate > 0 && (
                <FilterPill active={showVes} onClick={() => setShowVes((v) => !v)}>
                  Precios en Bs
                </FilterPill>
              )}
              <FilterPill active={includeIva} onClick={() => setIncludeIva((v) => !v)}>
                +16% IVA
              </FilterPill>
              {combosCount > 0 && (
                <FilterPill active={includeCombosExport} onClick={() => setIncludeCombosExport((v) => !v)}>
                  Incluir combos
                </FilterPill>
              )}
              {exportFormat === "visual" && (
                <FilterPill active={showPhotos} onClick={() => setShowPhotos((v) => !v)}>
                  Con fotos
                </FilterPill>
              )}
            </div>

            {data.categories.length > 0 && (
              <div className={styles.catFilter}>
                <span className={styles.catFilterLabel}>Categorías:</span>
                <div className={styles.catChips}>
                  <button
                    type="button"
                    className={cx(styles.catChip, selectedCategoryIds.length === 0 && styles.catChipActive)}
                    onClick={() => setSelectedCategoryIds([])}
                  >
                    Todas
                  </button>
                  {data.categories.map((cat) => {
                    const active = selectedCategoryIds.includes(cat.id);
                    return (
                      <button
                        key={cat.id}
                        type="button"
                        className={cx(styles.catChip, active && styles.catChipActive)}
                        onClick={() => toggleCategoryFilter(cat.id)}
                      >
                        {cat.name}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </section>

          <div className={styles.previewMeta}>
            <span>
              Vista previa · <strong>{exportProducts.length}</strong>{" "}
              {exportProducts.length === 1 ? "producto" : "productos"} en{" "}
              <strong>{exportGroups.length}</strong> {exportGroups.length === 1 ? "categoría" : "categorías"}
            </span>
            {includeIva && <Pill tone="lime">Incluye IVA 16%</Pill>}
          </div>

          {exportProducts.length === 0 ? (
            <EmptyState
              icon={<FileText />}
              title="Sin productos para mostrar"
              description="Ajusta los filtros de categorías o desactiva “Solo disponibles” para incluir productos agotados."
            />
          ) : (
            <div className={styles.previewStack}>
              {exportGroups.map((group) => (
                <section key={group.category} className={styles.previewGroup}>
                  <header className={styles.previewGroupHead}>
                    <h3>{group.category}</h3>
                    <span>{group.items.length}</span>
                  </header>

                  {exportFormat === "list" ? (
                    <ul className={styles.priceList}>
                      {group.items.map((item) => {
                        const usd = applyIvaPrice(item.priceUsd, includeIva);
                        const ves = showVes && data.business.rate > 0 ? round2(usd * data.business.rate) : null;
                        const soldOut = item.stock !== null && item.stock <= 0;
                        const detail =
                          item.isCombo && item.comboItems.length > 0
                            ? item.comboItems.map((c) => `${formatQty(c.quantity)}× ${c.name}`).join(" · ")
                            : item.description;
                        return (
                          <li key={item.id} className={cx(styles.priceRow, soldOut && styles.rowOut)}>
                            <div className={styles.priceRowMain}>
                              <div className={styles.priceRowTitle}>
                                {item.isCombo && <Pill tone="blue">Combo</Pill>}
                                <span>{item.name}</span>
                                {soldOut && <Pill tone="coral">Agotado</Pill>}
                              </div>
                              {detail && <p className={styles.priceRowSub}>{detail}</p>}
                            </div>
                            <div className={styles.priceRowValues}>
                              <strong className="num">{formatUSD(usd)}</strong>
                              {ves !== null && <span className="num">{formatVES(ves)}</span>}
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  ) : (
                    <div className={styles.visualGrid}>
                      {group.items.map((item) => {
                        const usd = applyIvaPrice(item.priceUsd, includeIva);
                        const ves = showVes && data.business.rate > 0 ? round2(usd * data.business.rate) : null;
                        const soldOut = item.stock !== null && item.stock <= 0;
                        const detail =
                          item.isCombo && item.comboItems.length > 0
                            ? item.comboItems.map((c) => `${formatQty(c.quantity)}× ${c.name}`).join(" · ")
                            : item.description;
                        return (
                          <article key={item.id} className={cx(styles.visualCard, soldOut && styles.rowOut)}>
                            {showPhotos && (
                              <ProductThumb name={item.name} imageUrl={item.imageUrl} className={styles.visualThumb} />
                            )}
                            <div className={styles.visualBody}>
                              <div className={styles.visualBadges}>
                                {item.isCombo && <Pill tone="blue">Combo</Pill>}
                                {soldOut && <Pill tone="coral">Agotado</Pill>}
                              </div>
                              <p className={styles.visualName}>{item.name}</p>
                              {detail && <p className={styles.visualSub}>{detail}</p>}
                              <div className={styles.visualPrices}>
                                <strong className="num">{formatUSD(usd)}</strong>
                                {ves !== null && <span className="num">{formatVES(ves)}</span>}
                              </div>
                            </div>
                          </article>
                        );
                      })}
                    </div>
                  )}
                </section>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ==================== TAB 3: PEDIDOS RECIBIDOS ==================== */}
      {tab === "orders" && (
        <div className={styles.stack}>
          <Chips<OrderFilter>
            label="Estado de pedidos"
            value={orderFilter}
            onChange={setOrderFilter}
            options={[
              { value: "pending", label: "Pendientes", count: pendingOrdersCount },
              {
                value: "completed",
                label: "Atendidos",
                count: data.orders.filter((o) => o.status === "completed").length,
              },
              { value: "all", label: "Todos", count: data.orders.length },
            ]}
          />

          {filteredOrders.length === 0 ? (
            <EmptyState
              icon={<ShoppingBag />}
              title={orderFilter === "pending" ? "Sin pedidos pendientes" : "Aún no hay pedidos"}
              description="Cuando tus clientes envíen un pedido desde el enlace público de tu catálogo, aparecerá aquí listo para cobrar."
              action={
                <Button variant="outline" icon={<Store />} onClick={() => setTab("online")}>
                  Ver enlace del catálogo
                </Button>
              }
            />
          ) : (
            <ul className={styles.orderList}>
              {filteredOrders.map((order) => {
                const st = ORDER_STATUS_META[order.status];
                const busy = updatingOrderId === order.id;
                return (
                  <li key={order.id} className={styles.orderCard}>
                    <div className={styles.orderHead}>
                      <div>
                        <div className={styles.orderTitle}>
                          <strong className="num">{order.orderCode}</strong>
                          <Pill tone={st.tone}>{st.label}</Pill>
                          {order.includeIva && <Pill tone="neutral">IVA 16%</Pill>}
                        </div>
                        <p className={styles.orderDate}>
                          {formatDay(order.createdAt)}, {formatTime(order.createdAt)}
                        </p>
                      </div>
                      <div className={styles.orderTotal}>
                        <strong className="num">{formatUSD(order.totalUsd)}</strong>
                        {order.totalVes > 0 && <span className="num">{formatVES(order.totalVes)}</span>}
                      </div>
                    </div>

                    <div className={styles.orderCustomer}>
                      <span>
                        <strong>{order.customerName}</strong>
                        {order.customerPhone ? ` · ${order.customerPhone}` : ""}
                      </span>
                      <span className={styles.orderBadge}>
                        {order.deliveryType === "delivery" ? <Truck aria-hidden /> : <Package aria-hidden />}
                        {order.deliveryType === "delivery" ? "Delivery" : "Retiro en tienda"}
                      </span>
                      {order.paymentMethod && <span className={styles.orderBadge}>{order.paymentMethod}</span>}
                    </div>

                    {order.deliveryType === "delivery" && order.address && (
                      <p className={styles.orderAddress}>
                        <MapPin aria-hidden />
                        {order.address}
                      </p>
                    )}

                    <ul className={styles.orderItems}>
                      {order.items.map((it, idx) => (
                        <li key={`${it.productId}-${idx}`}>
                          <span>
                            <strong>{formatQty(it.quantity)}×</strong> {it.name}
                          </span>
                          <span className="num">{formatUSD(it.lineTotalUsd)}</span>
                        </li>
                      ))}
                    </ul>

                    {order.notes && <p className={styles.orderNote}>Nota: {order.notes}</p>}

                    <div className={styles.orderActions}>
                      {canSell && order.status !== "cancelled" && (
                        <Button
                          size="sm"
                          variant="lime"
                          icon={<ShoppingCart />}
                          onClick={() => handleLoadOrderIntoPos(order)}
                        >
                          Cargar en Vender
                        </Button>
                      )}
                      {order.customerPhone && (
                        <Button
                          size="sm"
                          variant="outline"
                          icon={<MessageCircle />}
                          onClick={() => replyOrderOnWhatsApp(order)}
                        >
                          WhatsApp
                        </Button>
                      )}
                      {order.status === "pending" && (
                        <>
                          <Button
                            size="sm"
                            variant="soft"
                            icon={<Check />}
                            disabled={busy}
                            onClick={() => handleChangeOrderStatus(order, "completed")}
                          >
                            Atendido
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            icon={<X />}
                            disabled={busy}
                            onClick={() => handleChangeOrderStatus(order, "cancelled")}
                          >
                            Cancelar
                          </Button>
                        </>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </>
  );
}

function ConfigToggle({
  title,
  description,
  checked,
  onChange,
}: {
  title: string;
  description: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      className={styles.toggleRow}
      onClick={() => onChange(!checked)}
    >
      <div className={styles.toggleText}>
        <strong>{title}</strong>
        <span>{description}</span>
      </div>
      <span className={cx(styles.switchTrack, checked && styles.switchTrackOn)} aria-hidden>
        <span className={styles.switchThumb} />
      </span>
    </button>
  );
}

function FilterPill({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      className={cx(styles.filterPill, active && styles.filterPillActive)}
      onClick={onClick}
    >
      {active && <Check aria-hidden />}
      {children}
    </button>
  );
}
