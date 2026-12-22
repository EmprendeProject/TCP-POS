import { formatDay, formatQty, formatRate, formatTime, formatUSD, formatVES, round2 } from "@/lib/format";
import { IVA_RATE } from "@/features/pos/cart";
import { normalizeWhatsAppPhone } from "@/features/pos/receipt";

export const PUBLIC_CATALOG_CONFIG_KEY = "public_catalog";

export type CatalogConfig = {
  enabled: boolean;
  whatsappPhone: string;
  welcomeMessage: string;
  showPricesVes: boolean;
  hideOutOfStock: boolean;
  allowOrders: boolean;
  showIvaOption: boolean;
  includeCombos: boolean;
};

export const DEFAULT_CATALOG_CONFIG: CatalogConfig = {
  enabled: false,
  whatsappPhone: "",
  welcomeMessage: "Explora nuestros productos y combos disponibles. Arma tu pedido y envíalo directo por WhatsApp.",
  showPricesVes: true,
  hideOutOfStock: true,
  allowOrders: true,
  showIvaOption: true,
  includeCombos: true,
};

export function parseCatalogConfig(raw: unknown, fallbackPhone?: string | null): CatalogConfig {
  const fallback = (fallbackPhone ?? "").trim();
  if (!raw || typeof raw !== "object") {
    return { ...DEFAULT_CATALOG_CONFIG, whatsappPhone: fallback };
  }
  const obj = raw as Record<string, unknown>;
  const phone = typeof obj.whatsappPhone === "string" ? obj.whatsappPhone.trim() : fallback;
  const welcome =
    typeof obj.welcomeMessage === "string" ? obj.welcomeMessage.trim().slice(0, 240) : DEFAULT_CATALOG_CONFIG.welcomeMessage;

  return {
    enabled: typeof obj.enabled === "boolean" ? obj.enabled : DEFAULT_CATALOG_CONFIG.enabled,
    whatsappPhone: phone,
    welcomeMessage: welcome,
    showPricesVes: typeof obj.showPricesVes === "boolean" ? obj.showPricesVes : DEFAULT_CATALOG_CONFIG.showPricesVes,
    hideOutOfStock: typeof obj.hideOutOfStock === "boolean" ? obj.hideOutOfStock : DEFAULT_CATALOG_CONFIG.hideOutOfStock,
    allowOrders: typeof obj.allowOrders === "boolean" ? obj.allowOrders : DEFAULT_CATALOG_CONFIG.allowOrders,
    showIvaOption: typeof obj.showIvaOption === "boolean" ? obj.showIvaOption : DEFAULT_CATALOG_CONFIG.showIvaOption,
    includeCombos: typeof obj.includeCombos === "boolean" ? obj.includeCombos : DEFAULT_CATALOG_CONFIG.includeCombos,
  };
}

export type CatalogComboPart = {
  productId: string;
  name: string;
  quantity: number;
  stock: number | null;
};

export type CatalogProduct = {
  id: string;
  name: string;
  description: string | null;
  imageUrl: string | null;
  categoryId: string | null;
  categoryName: string;
  priceUsd: number;
  isCombo: boolean;
  comboItems: CatalogComboPart[];
  /** Cantidad disponible (para combos, armables según sus componentes); null si es receta/sin límite. */
  stock: number | null;
};

export type CatalogBusinessInfo = {
  id: string;
  name: string;
  slug: string;
  logoUrl: string | null;
  taxId: string | null;
  phone: string | null;
  address: string | null;
  branchName: string;
  brandColor: string | null;
  rate: number;
};

export type CatalogOrderStatus = "pending" | "completed" | "cancelled";

export type CatalogOrderItem = {
  productId: string;
  name: string;
  quantity: number;
  unitPriceUsd: number;
  lineTotalUsd: number;
};

export type CatalogOrder = {
  id: string;
  orderCode: string;
  status: CatalogOrderStatus;
  createdAt: string;
  customerName: string;
  customerPhone: string | null;
  deliveryType: "pickup" | "delivery";
  address: string | null;
  paymentMethod: string | null;
  notes: string | null;
  includeIva: boolean;
  rateUsed: number;
  subtotalUsd: number;
  taxUsd: number;
  totalUsd: number;
  totalVes: number;
  items: CatalogOrderItem[];
};

export function applyIvaPrice(priceUsd: number, includeIva: boolean): number {
  return includeIva ? round2(priceUsd * (1 + IVA_RATE)) : round2(priceUsd);
}

/** Agrupa productos por categoría preservando orden y poniendo Combos primero si existen. */
export function groupCatalogByCategory(products: CatalogProduct[]): Array<{ category: string; items: CatalogProduct[] }> {
  const map = new Map<string, CatalogProduct[]>();
  for (const p of products) {
    const label = p.isCombo && p.categoryName === "Sin categoría" ? "Combos" : p.categoryName;
    const list = map.get(label) ?? [];
    list.push(p);
    map.set(label, list);
  }
  return [...map.entries()]
    .sort(([a], [b]) => {
      if (a === "Combos") return -1;
      if (b === "Combos") return 1;
      if (a === "Sin categoría") return 1;
      if (b === "Sin categoría") return -1;
      return a.localeCompare(b, "es");
    })
    .map(([category, items]) => ({ category, items }));
}

export type PriceListExportOptions = {
  format: "visual" | "list";
  showVes: boolean;
  includeIva: boolean;
  showPhotos: boolean;
  catalogUrl?: string;
};

/** Genera un texto limpio y agrupado por categoría listo para pegar o enviar por WhatsApp. */
export function buildPriceListWhatsAppText(
  business: CatalogBusinessInfo,
  products: CatalogProduct[],
  options: Pick<PriceListExportOptions, "showVes" | "includeIva" | "catalogUrl">
): string {
  const groups = groupCatalogByCategory(products);
  const nowLabel = formatDay(new Date().toISOString());
  const lines: string[] = [
    `*${business.name.toUpperCase()}*`,
    `Lista de precios · ${nowLabel}`,
  ];
  if (business.address) lines.push(business.address);
  if (options.showVes && business.rate > 0) {
    lines.push(`Tasa ref.: Bs ${formatRate(business.rate)} / $`);
  }
  if (options.includeIva) {
    lines.push("_Precios incluyen IVA (16%)_");
  }
  lines.push("------------------------------");

  for (const group of groups) {
    lines.push("");
    lines.push(`*${group.category.toUpperCase()}*`);
    for (const item of group.items) {
      const usd = applyIvaPrice(item.priceUsd, options.includeIva);
      const vesPart =
        options.showVes && business.rate > 0 ? ` (${formatVES(round2(usd * business.rate))})` : "";
      const soldOut = item.stock !== null && item.stock <= 0 ? " [Agotado]" : "";
      lines.push(`• ${item.name} — *${formatUSD(usd)}*${vesPart}${soldOut}`);
      if (item.isCombo && item.comboItems.length > 0) {
        lines.push(`   _${item.comboItems.map((c) => `${formatQty(c.quantity)}× ${c.name}`).join(" + ")}_`);
      }
    }
  }

  lines.push("");
  lines.push("------------------------------");
  if (options.catalogUrl) {
    lines.push(`Haz tu pedido en línea aquí:\n${options.catalogUrl}`);
  } else {
    lines.push("Escríbenos para confirmar tu pedido.");
  }

  return lines.join("\n");
}

/** Genera el mensaje de pedido que el cliente envía al WhatsApp del negocio. */
export function buildCatalogOrderWhatsAppText(input: {
  businessName: string;
  orderCode: string;
  customerName: string;
  customerPhone?: string | null;
  deliveryType: "pickup" | "delivery";
  address?: string | null;
  paymentMethod?: string | null;
  notes?: string | null;
  includeIva: boolean;
  rateUsed: number;
  showVes: boolean;
  subtotalUsd: number;
  taxUsd: number;
  totalUsd: number;
  totalVes: number;
  items: CatalogOrderItem[];
}): string {
  const lines = [
    `*NUEVO PEDIDO ${input.orderCode}*`,
    `*${input.businessName}*`,
    "------------------------------",
    `*Cliente:* ${input.customerName}`,
    input.customerPhone ? `*Teléfono:* ${input.customerPhone}` : null,
    `*Entrega:* ${input.deliveryType === "delivery" ? "Delivery" : "Retiro en tienda"}`,
    input.deliveryType === "delivery" && input.address ? `*Dirección:* ${input.address}` : null,
    input.paymentMethod ? `*Pago:* ${input.paymentMethod}` : null,
    "------------------------------",
    ...input.items.map((it) => `• ${formatQty(it.quantity)}× ${it.name} — ${formatUSD(it.lineTotalUsd)}`),
    "------------------------------",
    input.taxUsd > 0 ? `Subtotal: ${formatUSD(input.subtotalUsd)}` : null,
    input.taxUsd > 0 ? `IVA (16%): +${formatUSD(input.taxUsd)}` : null,
    `*TOTAL USD: ${formatUSD(input.totalUsd)}*`,
    input.showVes && input.rateUsed > 0 ? `*TOTAL Bs: ${formatVES(input.totalVes)}*` : null,
    input.showVes && input.rateUsed > 0 ? `Tasa ref.: Bs ${formatRate(input.rateUsed)} / $` : null,
    input.notes ? `------------------------------\n*Nota:* ${input.notes}` : null,
  ].filter((l): l is string => Boolean(l));

  return lines.join("\n");
}

export function buildWhatsAppDirectUrl(phone: string, text: string): string {
  const normalized = normalizeWhatsAppPhone(phone);
  const encoded = encodeURIComponent(text);
  return normalized ? `https://wa.me/${normalized}?text=${encoded}` : `https://wa.me/?text=${encoded}`;
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Genera HTML A4/Carta limpio para imprimir o guardar como PDF (catálogo visual o lista de precios). */
export function buildPrintableCatalogHtml(
  business: CatalogBusinessInfo,
  products: CatalogProduct[],
  options: PriceListExportOptions
): string {
  const groups = groupCatalogByCategory(products);
  const nowIso = new Date().toISOString();
  const dateLabel = `${formatDay(nowIso)}, ${formatTime(nowIso)}`;
  const accent = business.brandColor || "#cdeb7c";

  const logoHtml = business.logoUrl
    ? `<img class="logo" src="${escapeHtml(business.logoUrl)}" alt="" />`
    : `<div class="logo-fallback">${escapeHtml(business.name.charAt(0).toUpperCase())}</div>`;

  const bodyHtml = groups
    .map((group) => {
      if (options.format === "list") {
        const rows = group.items
          .map((item) => {
            const usd = applyIvaPrice(item.priceUsd, options.includeIva);
            const ves = options.showVes && business.rate > 0 ? formatVES(round2(usd * business.rate)) : null;
            const comboText =
              item.isCombo && item.comboItems.length > 0
                ? item.comboItems.map((c) => `${formatQty(c.quantity)}× ${c.name}`).join(" · ")
                : item.description;
            const soldOut = item.stock !== null && item.stock <= 0;
            return `
              <tr class="${soldOut ? "out" : ""}">
                <td class="col-name">
                  <div class="item-name">
                    ${item.isCombo ? `<span class="badge">Combo</span>` : ""}
                    ${escapeHtml(item.name)}
                    ${soldOut ? `<span class="badge-out">Agotado</span>` : ""}
                  </div>
                  ${comboText ? `<div class="item-sub">${escapeHtml(comboText)}</div>` : ""}
                </td>
                <td class="col-price num">${escapeHtml(formatUSD(usd))}</td>
                ${options.showVes && business.rate > 0 ? `<td class="col-ves num">${escapeHtml(ves ?? "")}</td>` : ""}
              </tr>`;
          })
          .join("");

        return `
          <section class="group">
            <h2 class="group-title">${escapeHtml(group.category)} <span>${group.items.length}</span></h2>
            <table class="price-table">
              <thead>
                <tr>
                  <th>Producto</th>
                  <th class="col-price">Precio USD</th>
                  ${options.showVes && business.rate > 0 ? `<th class="col-ves">Precio Bs</th>` : ""}
                </tr>
              </thead>
              <tbody>${rows}</tbody>
            </table>
          </section>`;
      }

      const cards = group.items
        .map((item) => {
          const usd = applyIvaPrice(item.priceUsd, options.includeIva);
          const ves = options.showVes && business.rate > 0 ? formatVES(round2(usd * business.rate)) : null;
          const comboText =
            item.isCombo && item.comboItems.length > 0
              ? item.comboItems.map((c) => `${formatQty(c.quantity)}× ${c.name}`).join(" · ")
              : item.description;
          const soldOut = item.stock !== null && item.stock <= 0;
          const thumbHtml = options.showPhotos
            ? item.imageUrl
              ? `<div class="card-img"><img src="${escapeHtml(item.imageUrl)}" alt="" /></div>`
              : `<div class="card-img card-img-empty">${escapeHtml(item.name.slice(0, 2).toUpperCase())}</div>`
            : "";

          return `
            <article class="card ${soldOut ? "out" : ""}">
              ${thumbHtml}
              <div class="card-body">
                <div class="card-top">
                  ${item.isCombo ? `<span class="badge">Combo</span>` : ""}
                  ${soldOut ? `<span class="badge-out">Agotado</span>` : ""}
                </div>
                <h3 class="card-name">${escapeHtml(item.name)}</h3>
                ${comboText ? `<p class="card-sub">${escapeHtml(comboText)}</p>` : ""}
                <div class="card-prices">
                  <strong class="num">${escapeHtml(formatUSD(usd))}</strong>
                  ${ves ? `<span class="num">${escapeHtml(ves)}</span>` : ""}
                </div>
              </div>
            </article>`;
        })
        .join("");

      return `
        <section class="group">
          <h2 class="group-title">${escapeHtml(group.category)} <span>${group.items.length}</span></h2>
          <div class="grid">${cards}</div>
        </section>`;
    })
    .join("");

  return `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="utf-8" />
  <title>Catálogo · ${escapeHtml(business.name)}</title>
  <style>
    @page { size: letter portrait; margin: 12mm; }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Inter, Roboto, sans-serif;
      color: #0e0e1d;
      background: #fff;
      font-size: 12px;
      line-height: 1.38;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      padding: 16px 18px;
      border-radius: 16px;
      background: #0e0e1d;
      color: #fff;
      margin-bottom: 18px;
    }
    .brand { display: flex; align-items: center; gap: 12px; min-width: 0; }
    .logo {
      width: 52px; height: 52px; border-radius: 12px; object-fit: cover; background: #fff; flex: none;
    }
    .logo-fallback {
      width: 52px; height: 52px; border-radius: 12px; background: ${escapeHtml(accent)};
      color: #0e0e1d; font-size: 22px; font-weight: 700; display: grid; place-items: center; flex: none;
    }
    .biz-name { font-size: 20px; font-weight: 700; letter-spacing: -0.02em; }
    .biz-meta { font-size: 11.5px; color: rgba(255,255,255,0.75); margin-top: 2px; }
    .header-right { text-align: right; flex: none; }
    .pill {
      display: inline-block; padding: 4px 10px; border-radius: 999px;
      background: ${escapeHtml(accent)}; color: #0e0e1d; font-weight: 700; font-size: 11px;
    }
    .header-date { font-size: 11px; color: rgba(255,255,255,0.72); margin-top: 4px; }
    .num { font-variant-numeric: tabular-nums; white-space: nowrap; }
    .group { margin-bottom: 18px; }
    .group-title {
      display: flex; align-items: center; gap: 8px;
      font-size: 14px; font-weight: 700; letter-spacing: -0.01em;
      padding-bottom: 6px; margin-bottom: 10px;
      border-bottom: 2px solid #0e0e1d;
      break-after: avoid;
    }
    .group-title span {
      display: inline-grid; place-items: center; min-width: 22px; height: 20px; padding: 0 6px;
      border-radius: 999px; background: #f2f2f5; font-size: 11px; font-weight: 600; color: #565668;
    }
    .price-table { width: 100%; border-collapse: collapse; }
    .price-table th {
      text-align: left; font-size: 10.5px; text-transform: uppercase; letter-spacing: 0.04em;
      color: #565668; padding: 6px 8px; border-bottom: 1px solid #e4e4ea;
    }
    .price-table td { padding: 7px 8px; border-bottom: 1px solid #efeff4; vertical-align: middle; }
    .price-table tr { break-inside: avoid; }
    .col-price, .col-ves { text-align: right; width: 1%; }
    .col-price { font-weight: 700; font-size: 13px; }
    .col-ves { color: #565668; font-size: 11.5px; }
    .item-name { font-weight: 600; font-size: 12.5px; display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
    .item-sub { font-size: 11px; color: #67677a; margin-top: 1px; }
    .grid {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 10px;
    }
    .card {
      border: 1px solid #e6e6ec;
      border-radius: 14px;
      overflow: hidden;
      background: #fff;
      display: flex;
      flex-direction: column;
      break-inside: avoid;
    }
    .card-img { width: 100%; aspect-ratio: 4 / 3; background: #f4f4f7; overflow: hidden; }
    .card-img img { width: 100%; height: 100%; object-fit: cover; display: block; }
    .card-img-empty {
      display: grid; place-items: center; font-size: 22px; font-weight: 700; color: #9a9aac;
    }
    .card-body { padding: 9px 10px 10px; display: flex; flex-direction: column; gap: 4px; flex: 1; }
    .card-top { display: flex; gap: 4px; flex-wrap: wrap; }
    .card-name { font-size: 12.5px; font-weight: 600; line-height: 1.25; }
    .card-sub { font-size: 10.5px; color: #67677a; line-height: 1.3; }
    .card-prices {
      margin-top: auto; padding-top: 6px;
      display: flex; align-items: baseline; justify-content: space-between; gap: 6px;
    }
    .card-prices strong { font-size: 15px; font-weight: 700; }
    .card-prices span { font-size: 11px; color: #565668; }
    .badge {
      display: inline-block; padding: 1px 6px; border-radius: 999px;
      background: #0e0e1d; color: ${escapeHtml(accent)}; font-size: 9.5px; font-weight: 700;
    }
    .badge-out {
      display: inline-block; padding: 1px 6px; border-radius: 999px;
      background: #fde8e2; color: #b4441c; font-size: 9.5px; font-weight: 700;
    }
    .out { opacity: 0.55; }
    .footer {
      margin-top: 14px; padding-top: 10px; border-top: 1px solid #e4e4ea;
      display: flex; justify-content: space-between; gap: 12px; font-size: 10.5px; color: #67677a;
    }
  </style>
</head>
<body>
  <header class="header">
    <div class="brand">
      ${logoHtml}
      <div>
        <div class="biz-name">${escapeHtml(business.name)}</div>
        <div class="biz-meta">
          ${[
            business.taxId ? `RIF: ${business.taxId}` : null,
            business.phone ? `Tel: ${business.phone}` : null,
            business.address || null,
          ]
            .filter(Boolean)
            .map((t) => escapeHtml(t!))
            .join(" · ")}
        </div>
      </div>
    </div>
    <div class="header-right">
      <div class="pill">${options.format === "visual" ? "CATÁLOGO" : "LISTA DE PRECIOS"}${options.includeIva ? " · C/IVA 16%" : ""}</div>
      <div class="header-date">${escapeHtml(dateLabel)}</div>
      ${
        options.showVes && business.rate > 0
          ? `<div class="header-date num">Tasa ref.: Bs ${escapeHtml(formatRate(business.rate))} / $</div>`
          : ""
      }
    </div>
  </header>

  ${bodyHtml}

  <footer class="footer">
    <span>${escapeHtml(business.name)} · ${products.length} productos</span>
    <span>${options.catalogUrl ? `Pedidos online: ${escapeHtml(options.catalogUrl)}` : "Precios sujetos a cambio sin previo aviso."}</span>
  </footer>
</body>
</html>`;
}

/** Imprime o guarda como PDF el catálogo / lista de precios mediante un iframe aislado. */
export function printCatalogDocument(
  business: CatalogBusinessInfo,
  products: CatalogProduct[],
  options: PriceListExportOptions
): void {
  const html = buildPrintableCatalogHtml(business, products, options);
  const iframe = document.createElement("iframe");
  iframe.setAttribute("aria-hidden", "true");
  iframe.style.position = "fixed";
  iframe.style.right = "0";
  iframe.style.bottom = "0";
  iframe.style.width = "0";
  iframe.style.height = "0";
  iframe.style.border = "0";
  iframe.style.visibility = "hidden";
  document.body.appendChild(iframe);

  const win = iframe.contentWindow;
  const doc = iframe.contentDocument ?? win?.document;
  if (!win || !doc) {
    iframe.remove();
    return;
  }

  let cleaned = false;
  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    iframe.remove();
  };

  let printed = false;
  const triggerPrint = () => {
    if (printed) return;
    printed = true;
    win.addEventListener("afterprint", cleanup, { once: true });
    win.focus();
    win.print();
    window.setTimeout(cleanup, 60_000);
  };

  doc.open();
  doc.write(html);
  doc.close();

  const imgs = Array.from(doc.querySelectorAll("img"));
  const pending = imgs.filter((img) => !img.complete);
  if (pending.length > 0) {
    let left = pending.length;
    const doneOne = () => {
      left -= 1;
      if (left <= 0) window.setTimeout(triggerPrint, 80);
    };
    for (const img of pending) {
      img.addEventListener("load", doneOne, { once: true });
      img.addEventListener("error", doneOne, { once: true });
    }
    window.setTimeout(triggerPrint, 2500);
  } else {
    window.setTimeout(triggerPrint, 80);
  }
}
