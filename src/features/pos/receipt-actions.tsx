"use client";

import { useEffect, useState } from "react";
import { ChevronDown, ChevronUp, MessageCircle, Phone, Printer } from "lucide-react";
import { cx } from "@/lib/cx";
import { formatDay, formatMoney, formatQty, formatRate, formatTime, formatUSD, formatVES } from "@/lib/format";
import { Button } from "@/components/ui/button";
import {
  buildWhatsAppReceiptUrl,
  printThermalTicket,
  type PaperWidth,
  type ReceiptTicket,
} from "./receipt";
import styles from "./receipt-actions.module.css";

const PAPER_STORAGE_KEY = "tcp.printer.width";

export function ReceiptActions({
  ticket,
  showPreviewToggle = true,
}: {
  ticket: ReceiptTicket;
  showPreviewToggle?: boolean;
}) {
  const [phone, setPhone] = useState("");
  const [paperWidth, setPaperWidth] = useState<PaperWidth>("80mm");
  const [previewOpen, setPreviewOpen] = useState(false);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(PAPER_STORAGE_KEY);
      if (saved === "58mm" || saved === "80mm") setPaperWidth(saved);
    } catch {
      // ignorar
    }
  }, []);

  function selectWidth(next: PaperWidth) {
    setPaperWidth(next);
    try {
      window.localStorage.setItem(PAPER_STORAGE_KEY, next);
    } catch {
      // ignorar
    }
  }

  function handleWhatsApp() {
    const url = buildWhatsAppReceiptUrl(ticket, phone);
    window.open(url, "_blank", "noopener,noreferrer");
  }

  function handlePrint() {
    printThermalTicket(ticket, paperWidth);
  }

  return (
    <div className={styles.wrap}>
      <div className={styles.phoneRow}>
        <label className={styles.phoneInputWrap}>
          <Phone aria-hidden />
          <input
            type="tel"
            className={styles.phoneInput}
            placeholder="WhatsApp cliente (opcional, ej. 0412…)"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            aria-label="Teléfono WhatsApp del cliente (opcional)"
          />
        </label>
        <div className={styles.widthSeg} role="radiogroup" aria-label="Ancho de papel térmico">
          {(["80mm", "58mm"] as PaperWidth[]).map((w) => (
            <button
              key={w}
              type="button"
              role="radio"
              aria-checked={paperWidth === w}
              className={cx(styles.widthBtn, paperWidth === w && styles.widthBtnActive)}
              onClick={() => selectWidth(w)}
            >
              {w}
            </button>
          ))}
        </div>
      </div>

      <div className={styles.actions}>
        <Button variant="outline" size="md" icon={<Printer />} onClick={handlePrint}>
          Imprimir ticket
        </Button>
        <Button variant="dark" size="md" icon={<MessageCircle />} onClick={handleWhatsApp}>
          WhatsApp
        </Button>
      </div>

      {showPreviewToggle && (
        <>
          <button
            type="button"
            className={styles.previewToggle}
            onClick={() => setPreviewOpen((v) => !v)}
            aria-expanded={previewOpen}
          >
            {previewOpen ? <ChevronUp aria-hidden /> : <ChevronDown aria-hidden />}
            {previewOpen ? "Ocultar vista previa del ticket" : "Ver vista previa del ticket"}
          </button>

          {previewOpen && <ThermalPreview ticket={ticket} />}
        </>
      )}
    </div>
  );
}

function ThermalPreview({ ticket }: { ticket: ReceiptTicket }) {
  const dateLabel = `${formatDay(ticket.createdAt)}, ${formatTime(ticket.createdAt)}`;
  const taxUsd = ticket.taxUsd ?? 0;
  const showBreakdown = ticket.discountUsd > 0 || taxUsd > 0;
  return (
    <div className={styles.paper}>
      <div className={styles.paperCenter}>
        <p className={styles.paperBiz}>{ticket.businessName}</p>
        {ticket.businessTaxId && <p className={styles.paperMuted}>RIF: {ticket.businessTaxId}</p>}
        <p className={styles.paperMuted}>
          {ticket.branchName}
          {ticket.businessPhone ? ` · ${ticket.businessPhone}` : ""}
        </p>
        {ticket.businessAddress && <p className={styles.paperMuted}>{ticket.businessAddress}</p>}
      </div>

      <div className={styles.paperSep} />

      <div className={styles.paperRow}>
        <span>Ticket</span>
        <strong>{ticket.saleNumber}</strong>
      </div>
      <div className={styles.paperRow}>
        <span>Fecha</span>
        <span>{dateLabel}</span>
      </div>
      <div className={styles.paperRow}>
        <span>Atendió</span>
        <span>{ticket.sellerName}</span>
      </div>

      <div className={styles.paperSep} />

      {ticket.items.map((item, idx) => (
        <div key={idx} className={styles.paperRow}>
          <span>
            {formatQty(item.quantity)}× {item.name}
          </span>
          <strong className="num">{formatUSD(item.lineTotalUsd)}</strong>
        </div>
      ))}

      <div className={styles.paperSep} />

      {showBreakdown && (
        <div className={styles.paperRow}>
          <span>Subtotal</span>
          <span className="num">{formatUSD(ticket.subtotalUsd)}</span>
        </div>
      )}
      {ticket.discountUsd > 0 && (
        <div className={styles.paperRow}>
          <span>Descuento</span>
          <span className="num">−{formatUSD(ticket.discountUsd)}</span>
        </div>
      )}
      {taxUsd > 0 && (
        <div className={styles.paperRow}>
          <span>IVA (16%)</span>
          <span className="num">+{formatUSD(taxUsd)}</span>
        </div>
      )}
      <div className={cx(styles.paperRow, styles.paperTotal)}>
        <span>TOTAL USD</span>
        <span className="num">{formatUSD(ticket.totalUsd)}</span>
      </div>
      <div className={styles.paperRow}>
        <span>TOTAL Bs</span>
        <strong className="num">{formatVES(ticket.totalVes)}</strong>
      </div>
      {ticket.rateUsed > 0 && (
        <p className={styles.paperMuted} style={{ textAlign: "right" }}>
          Tasa: Bs {formatRate(ticket.rateUsed)} / $
        </p>
      )}

      {ticket.payments.length > 0 && (
        <>
          <div className={styles.paperSep} />
          {ticket.payments.map((p, idx) => (
            <div key={idx} className={styles.paperRow}>
              <span>
                {p.methodName}
                {p.reference ? ` (${p.reference})` : ""}
              </span>
              <span className="num">{formatMoney(p.amountOriginal, p.currency)}</span>
            </div>
          ))}
        </>
      )}

      <div className={styles.paperSep} />
      <p className={styles.paperDisclaimer}>COMPROBANTE DE CONTROL INTERNO — NO VÁLIDO COMO FACTURA FISCAL</p>
    </div>
  );
}
