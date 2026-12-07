import { formatDay, formatMoney, formatQty, formatRate, formatTime, formatUSD, formatVES } from "@/lib/format";

export type PaperWidth = "80mm" | "58mm";

export type ReceiptItem = {
  name: string;
  quantity: number;
  unitPriceUsd: number;
  lineTotalUsd: number;
};

export type ReceiptPayment = {
  methodName: string;
  currency: "USD" | "VES";
  amountOriginal: number;
  reference?: string | null;
};

export type ReceiptTicket = {
  businessName: string;
  businessLogoUrl?: string | null;
  businessTaxId?: string | null;
  businessPhone?: string | null;
  businessAddress?: string | null;
  branchName: string;
  sellerName: string;
  saleNumber: string;
  createdAt: string;
  status?: string;
  rateUsed: number;
  subtotalUsd: number;
  discountUsd: number;
  taxUsd?: number;
  totalUsd: number;
  totalVes: number;
  items: ReceiptItem[];
  payments: ReceiptPayment[];
  change?: { usd: number; ves: number };
};

const DEFAULT_DISCLAIMER = "COMPROBANTE DE CONTROL INTERNO — NO VÁLIDO COMO FACTURA FISCAL";

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Normaliza teléfonos venezolanos (ej. 0412-1234567 → 584121234567) o internacionales para wa.me. */
export function normalizeWhatsAppPhone(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  const digits = trimmed.replace(/\D/g, "");
  if (!digits) return "";
  // Número local venezolano con 0 inicial (ej. 0412..., 0414..., 0416..., 0424..., 0426..., 0212...)
  if (digits.length === 11 && digits.startsWith("0")) {
    return `58${digits.slice(1)}`;
  }
  // Número venezolano sin 0 inicial (10 dígitos empezando por 4 o 2)
  if (digits.length === 10 && (digits.startsWith("4") || digits.startsWith("2"))) {
    return `58${digits}`;
  }
  return digits;
}

export function buildWhatsAppReceiptText(ticket: ReceiptTicket): string {
  const dateLabel = `${formatDay(ticket.createdAt)}, ${formatTime(ticket.createdAt)}`;
  const headerDetails = [
    ticket.businessTaxId ? `RIF: ${ticket.businessTaxId}` : null,
    [ticket.branchName, ticket.businessPhone].filter(Boolean).join(" · ") || null,
    ticket.businessAddress || null,
  ].filter(Boolean);

  const changeParts = ticket.change
    ? [
        ticket.change.usd > 0 ? formatMoney(ticket.change.usd, "USD") : null,
        ticket.change.ves > 0 ? formatMoney(ticket.change.ves, "VES") : null,
      ].filter(Boolean)
    : [];

  const taxUsd = ticket.taxUsd ?? 0;
  const showBreakdown = ticket.discountUsd > 0 || taxUsd > 0;

  const lines = [
    `*${ticket.businessName}*`,
    ...headerDetails,
    "------------------------------",
    `*Ticket:* ${ticket.saleNumber}`,
    `*Fecha:* ${dateLabel}`,
    `*Atendido por:* ${ticket.sellerName}`,
    ticket.status && ticket.status !== "completed" ? `*Estado:* ${ticket.status.toUpperCase()}` : null,
    "------------------------------",
    ...ticket.items.map(
      (i) => `${formatQty(i.quantity)}× ${i.name} — ${formatUSD(i.lineTotalUsd)}`
    ),
    "------------------------------",
    showBreakdown ? `Subtotal: ${formatUSD(ticket.subtotalUsd)}` : null,
    ticket.discountUsd > 0 ? `Descuento: -${formatUSD(ticket.discountUsd)}` : null,
    taxUsd > 0 ? `IVA (16%): +${formatUSD(taxUsd)}` : null,
    `*TOTAL USD: ${formatUSD(ticket.totalUsd)}*`,
    `*TOTAL Bs: ${formatVES(ticket.totalVes)}*`,
    ticket.rateUsed > 0 ? `Tasa: Bs ${formatRate(ticket.rateUsed)} / $` : null,
    ticket.payments.length > 0 ? "------------------------------" : null,
    ticket.payments.length > 0 ? "*Pagos:*" : null,
    ...ticket.payments.map(
      (p) =>
        `• ${p.methodName}: ${formatMoney(p.amountOriginal, p.currency)}${p.reference ? ` (Ref: ${p.reference})` : ""}`
    ),
    changeParts.length > 0 ? `Vuelto entregado: ${changeParts.join(" + ")}` : null,
    "------------------------------",
    "_¡Gracias por tu compra!_",
    `_${DEFAULT_DISCLAIMER}_`,
  ].filter((l): l is string => Boolean(l));

  return lines.join("\n");
}

export function buildWhatsAppReceiptUrl(ticket: ReceiptTicket, customerPhone = ""): string {
  const text = encodeURIComponent(buildWhatsAppReceiptText(ticket));
  const phone = normalizeWhatsAppPhone(customerPhone);
  return phone ? `https://wa.me/${phone}?text=${text}` : `https://wa.me/?text=${text}`;
}

function buildPrintableHtml(ticket: ReceiptTicket, width: PaperWidth): string {
  const dateLabel = `${formatDay(ticket.createdAt)}, ${formatTime(ticket.createdAt)}`;
  const fontSize = width === "58mm" ? "11px" : "12px";
  const bodyWidth = width === "58mm" ? "52mm" : "72mm";

  const changeParts = ticket.change
    ? [
        ticket.change.usd > 0 ? formatMoney(ticket.change.usd, "USD") : null,
        ticket.change.ves > 0 ? formatMoney(ticket.change.ves, "VES") : null,
      ].filter(Boolean)
    : [];

  const itemsHtml = ticket.items
    .map(
      (item) => `
      <div class="item">
        <div class="row">
          <span class="name">${escapeHtml(formatQty(item.quantity))}× ${escapeHtml(item.name)}</span>
          <span class="num bold">${escapeHtml(formatUSD(item.lineTotalUsd))}</span>
        </div>
        ${
          item.quantity !== 1
            ? `<div class="sub num">${escapeHtml(formatUSD(item.unitPriceUsd))} c/u</div>`
            : ""
        }
      </div>`
    )
    .join("");

  const paymentsHtml = ticket.payments
    .map(
      (pay) => `
      <div class="row">
        <span>${escapeHtml(pay.methodName)}${pay.reference ? ` (Ref: ${escapeHtml(pay.reference)})` : ""}</span>
        <span class="num">${escapeHtml(formatMoney(pay.amountOriginal, pay.currency))}</span>
      </div>`
    )
    .join("");

  const taxUsd = ticket.taxUsd ?? 0;
  const showBreakdown = ticket.discountUsd > 0 || taxUsd > 0;
  const logoHtml = ticket.businessLogoUrl
    ? `<img class="logo" src="${escapeHtml(ticket.businessLogoUrl)}" alt="" />`
    : "";

  return `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="utf-8" />
  <title>Ticket ${escapeHtml(ticket.saleNumber)}</title>
  <style>
    @page {
      size: ${width} auto;
      margin: 2mm 0;
    }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      width: ${bodyWidth};
      margin: 0 auto;
      padding: 4mm 2mm 8mm;
      color: #000;
      background: #fff;
      font-family: "Courier New", ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: ${fontSize};
      line-height: 1.35;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .center { text-align: center; }
    .logo {
      display: block;
      width: 44px;
      height: 44px;
      margin: 0 auto 6px;
      object-fit: contain;
      filter: grayscale(1) contrast(1.25);
    }
    .biz { font-size: 1.2em; font-weight: 700; text-transform: uppercase; letter-spacing: 0.02em; }
    .meta { font-size: 0.9em; margin-top: 2px; }
    .sep { border-top: 1px dashed #000; margin: 7px 0; }
    .item { margin-bottom: 5px; }
    .item:last-child { margin-bottom: 0; }
    .row { display: flex; justify-content: space-between; align-items: baseline; gap: 6px; }
    .name { flex: 1; word-break: break-word; }
    .sub { font-size: 0.85em; padding-left: 10px; }
    .num { font-variant-numeric: tabular-nums; white-space: nowrap; }
    .bold { font-weight: 700; }
    .total-usd { font-size: 1.22em; font-weight: 700; margin-top: 3px; }
    .total-ves { font-size: 1.05em; font-weight: 700; margin-top: 2px; }
    .rate { font-size: 0.85em; text-align: right; margin-top: 2px; }
    .section-title { font-weight: 700; margin-bottom: 3px; }
    .disclaimer { font-size: 0.78em; text-align: center; margin-top: 8px; line-height: 1.3; }
    .thanks { font-weight: 700; text-align: center; margin-top: 6px; }
  </style>
</head>
<body>
  <div class="center">
    ${logoHtml}
    <div class="biz">${escapeHtml(ticket.businessName)}</div>
    ${ticket.businessTaxId ? `<div class="meta">RIF: ${escapeHtml(ticket.businessTaxId)}</div>` : ""}
    <div class="meta">${escapeHtml(ticket.branchName)}</div>
    ${ticket.businessAddress ? `<div class="meta">${escapeHtml(ticket.businessAddress)}</div>` : ""}
    ${ticket.businessPhone ? `<div class="meta">Tel: ${escapeHtml(ticket.businessPhone)}</div>` : ""}
  </div>

  <div class="sep"></div>
  <div class="row"><span class="bold">Ticket:</span><span class="num bold">${escapeHtml(ticket.saleNumber)}</span></div>
  <div class="row"><span>Fecha:</span><span class="num">${escapeHtml(dateLabel)}</span></div>
  <div class="row"><span>Atendió:</span><span>${escapeHtml(ticket.sellerName)}</span></div>

  <div class="sep"></div>
  ${itemsHtml}

  <div class="sep"></div>
  ${
    showBreakdown
      ? `<div class="row"><span>Subtotal</span><span class="num">${escapeHtml(formatUSD(ticket.subtotalUsd))}</span></div>`
      : ""
  }
  ${
    ticket.discountUsd > 0
      ? `<div class="row"><span>Descuento</span><span class="num">-${escapeHtml(formatUSD(ticket.discountUsd))}</span></div>`
      : ""
  }
  ${
    taxUsd > 0
      ? `<div class="row"><span>IVA (16%)</span><span class="num">+${escapeHtml(formatUSD(taxUsd))}</span></div>`
      : ""
  }
  <div class="row total-usd"><span>TOTAL USD</span><span class="num">${escapeHtml(formatUSD(ticket.totalUsd))}</span></div>
  <div class="row total-ves"><span>TOTAL Bs</span><span class="num">${escapeHtml(formatVES(ticket.totalVes))}</span></div>
  ${
    ticket.rateUsed > 0
      ? `<div class="rate num">Tasa: Bs ${escapeHtml(formatRate(ticket.rateUsed))} / $</div>`
      : ""
  }

  ${
    ticket.payments.length > 0
      ? `<div class="sep"></div>
         <div class="section-title">Pagos</div>
         ${paymentsHtml}`
      : ""
  }
  ${
    changeParts.length > 0
      ? `<div class="row" style="margin-top:4px;"><span class="bold">Vuelto:</span><span class="num bold">${escapeHtml(changeParts.join(" + "))}</span></div>`
      : ""
  }

  <div class="sep"></div>
  <div class="thanks">¡Gracias por tu compra!</div>
  <div class="disclaimer">${escapeHtml(DEFAULT_DISCLAIMER)}</div>
</body>
</html>`;
}

/**
 * Imprime el ticket térmico usando un iframe aislado para no depender de popups
 * ni interferir con los estilos/portales de la aplicación.
 */
export function printThermalTicket(ticket: ReceiptTicket, width: PaperWidth = "80mm"): void {
  const html = buildPrintableHtml(ticket, width);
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
    // Respaldo para navegadores que no disparan afterprint (p. ej. algunos móviles).
    window.setTimeout(cleanup, 60_000);
  };

  doc.open();
  doc.write(html);
  doc.close();

  const img = doc.querySelector("img");
  if (img && !img.complete) {
    img.addEventListener("load", triggerPrint, { once: true });
    img.addEventListener("error", triggerPrint, { once: true });
    window.setTimeout(triggerPrint, 800);
  } else {
    window.setTimeout(triggerPrint, 60);
  }
}
