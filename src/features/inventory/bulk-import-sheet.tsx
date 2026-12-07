"use client";

import { useMemo, useRef, useState, useTransition, type DragEvent } from "react";
import { ArrowLeft, Check, ClipboardPaste, Download, FileSpreadsheet, Upload } from "lucide-react";
import { normalize } from "@/features/pos/cart";
import { cx } from "@/lib/cx";
import { formatQty, formatUSD } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Pill } from "@/components/ui/pill";
import { Sheet } from "@/components/ui/sheet";
import { useToast } from "@/components/ui/toast";
import { bulkImportProductsAction, parseBulkFileAction, type BulkImportSummary } from "./actions";
import {
  BULK_TEMPLATE_CSV,
  MAX_BULK_ROWS,
  mapGridToBulkProducts,
  parseDelimitedText,
  type BulkParseResult,
} from "./bulk-parser";
import type { InvProduct } from "./queries";
import styles from "./bulk-import-sheet.module.css";

type InputTab = "file" | "paste";
type DuplicateMode = "update" | "skip";
type StockMode = "ignore" | "add" | "set";

const CHUNK_SIZE = 50;
const PREVIEW_LIMIT = 80;

export function BulkImportSheet({
  open,
  onClose,
  existingProducts,
  canAdjustStock,
}: {
  open: boolean;
  onClose: () => void;
  existingProducts: InvProduct[];
  canAdjustStock: boolean;
}) {
  const toast = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const [tab, setTab] = useState<InputTab>("file");
  const [dragging, setDragging] = useState(false);
  const [pasteText, setPasteText] = useState("");
  const [fileName, setFileName] = useState<string | null>(null);
  const [parsed, setParsed] = useState<BulkParseResult | null>(null);
  const [onDuplicate, setOnDuplicate] = useState<DuplicateMode>("update");
  const [existingStockMode, setExistingStockMode] = useState<StockMode>("ignore");
  const [error, setError] = useState<string>();
  const [summary, setSummary] = useState<BulkImportSummary | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [parsing, startParsing] = useTransition();
  const [importing, setImporting] = useState(false);

  const existingBySku = useMemo(() => {
    const map = new Map<string, InvProduct>();
    for (const p of existingProducts) {
      if (p.sku) map.set(p.sku.trim().toLowerCase(), p);
    }
    return map;
  }, [existingProducts]);

  const existingByName = useMemo(() => {
    const map = new Map<string, InvProduct>();
    for (const p of existingProducts) {
      map.set(normalize(p.name), p);
    }
    return map;
  }, [existingProducts]);

  function resetAll() {
    setParsed(null);
    setSummary(null);
    setProgress(null);
    setError(undefined);
    setFileName(null);
    setPasteText("");
    setOnDuplicate("update");
    setExistingStockMode("ignore");
    if (fileRef.current) fileRef.current.value = "";
  }

  function handleClose() {
    if (importing || parsing) return;
    resetAll();
    onClose();
  }

  function downloadTemplate() {
    const blob = new Blob(["\uFEFF" + BULK_TEMPLATE_CSV], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "plantilla-inventario-tcp-pos.csv";
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  function handleFile(file: File | undefined) {
    if (!file) return;
    setError(undefined);
    setFileName(file.name);
    const fd = new FormData();
    fd.append("file", file);
    startParsing(async () => {
      const res = await parseBulkFileAction(fd);
      if (res.error || !res.result) {
        setError(res.error ?? "No se pudo leer el archivo.");
        return;
      }
      setParsed(res.result);
    });
  }

  function handleDrop(e: DragEvent<HTMLLabelElement>) {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files?.[0];
    handleFile(file);
  }

  function handleParsePaste() {
    setError(undefined);
    const grid = parseDelimitedText(pasteText);
    const res = mapGridToBulkProducts(grid);
    if (res.rows.length === 0) {
      setError("Pega al menos una fila con nombre y precio (separados por tabulador, coma o punto y coma).");
      return;
    }
    setFileName("Datos pegados");
    setParsed(res);
  }

  const annotated = useMemo(() => {
    if (!parsed) return { visibleRows: [], hiddenValidCount: 0, newCount: 0, existingCount: 0, existingHasStock: false };
    let newCount = 0;
    let existingCount = 0;
    let existingHasStock = false;

    const errorRows: Array<(typeof parsed.rows)[number] & { kind: "error" }> = [];
    const validRows: Array<(typeof parsed.rows)[number] & { kind: "new" | "existing" }> = [];

    for (const r of parsed.rows) {
      if (r.error) {
        errorRows.push({ ...r, kind: "error" });
        continue;
      }
      const exists =
        (r.sku ? existingBySku.has(r.sku.trim().toLowerCase()) : false) || existingByName.has(normalize(r.name));
      if (exists) {
        existingCount++;
        if (r.stock !== null) existingHasStock = true;
        validRows.push({ ...r, kind: "existing" });
      } else {
        newCount++;
        validRows.push({ ...r, kind: "new" });
      }
    }

    const shownValid = validRows.slice(0, PREVIEW_LIMIT);
    return {
      visibleRows: [...errorRows, ...shownValid],
      hiddenValidCount: Math.max(validRows.length - shownValid.length, 0),
      newCount,
      existingCount,
      existingHasStock,
    };
  }, [parsed, existingBySku, existingByName]);

  const actionableCount = annotated.newCount + (onDuplicate === "update" ? annotated.existingCount : 0);

  async function runImport() {
    if (!parsed) return;
    const validRows = parsed.rows
      .filter((r) => !r.error)
      .map(({ rowNumber, name, category, sku, notes, imageUrl, price, cost, stock, minStock }) => ({
        rowNumber,
        name,
        category,
        sku,
        notes,
        imageUrl,
        price,
        cost,
        stock: canAdjustStock ? stock : null,
        minStock,
      }));

    if (validRows.length === 0) {
      setError("No hay filas válidas para importar.");
      return;
    }

    setError(undefined);
    setImporting(true);
    setProgress({ done: 0, total: validRows.length });

    const totalSummary: BulkImportSummary = { created: 0, updated: 0, skipped: 0, failed: [] };

    try {
      for (let i = 0; i < validRows.length; i += CHUNK_SIZE) {
        const chunk = validRows.slice(i, i + CHUNK_SIZE);
        const isLast = i + CHUNK_SIZE >= validRows.length;
        const res = await bulkImportProductsAction({
          rows: chunk,
          onDuplicate,
          existingStockMode: canAdjustStock ? existingStockMode : "ignore",
          finalize: isLast,
        });

        if (res.error || !res.summary) {
          setError(res.error ?? "No se pudo completar la importación.");
          setImporting(false);
          return;
        }

        totalSummary.created += res.summary.created;
        totalSummary.updated += res.summary.updated;
        totalSummary.skipped += res.summary.skipped;
        totalSummary.failed.push(...res.summary.failed);
        setProgress({ done: Math.min(i + chunk.length, validRows.length), total: validRows.length });
      }

      setSummary(totalSummary);
      toast.success(
        `Importación lista: ${totalSummary.created} creados${totalSummary.updated ? `, ${totalSummary.updated} actualizados` : ""}.`
      );
    } catch {
      setError("Ocurrió un error de conexión durante la importación. Los lotes previos quedaron guardados.");
    } finally {
      setImporting(false);
    }
  }

  const busy = parsing || importing;
  const pct = progress && progress.total > 0 ? Math.round((progress.done / progress.total) * 100) : 0;

  const footer = summary ? (
    <Button block size="lg" onClick={handleClose}>
      Listo
    </Button>
  ) : parsed ? (
    <div className={styles.footerRow}>
      <Button variant="soft" size="lg" icon={<ArrowLeft />} disabled={busy} onClick={resetAll}>
        Volver
      </Button>
      <Button
        size="lg"
        icon={<Upload />}
        loading={importing}
        disabled={busy || actionableCount === 0}
        onClick={() => void runImport()}
      >
        {importing && progress
          ? `Importando ${progress.done}/${progress.total}…`
          : `Importar ${actionableCount} ${actionableCount === 1 ? "producto" : "productos"}`}
      </Button>
    </div>
  ) : tab === "paste" ? (
    <Button block size="lg" disabled={!pasteText.trim() || busy} onClick={handleParsePaste}>
      Revisar filas
    </Button>
  ) : undefined;

  return (
    <Sheet
      open={open}
      onClose={handleClose}
      dismissible={!busy}
      size="lg"
      title={summary ? "Importación completada" : parsed ? "Vista previa" : "Importar inventario masivo"}
      description={
        summary
          ? "Tu catálogo ya quedó actualizado."
          : parsed
            ? `${fileName ?? "Archivo"} · revisa antes de confirmar.`
            : `Sube un Excel (.xlsx), un CSV o pega tu lista (hasta ${MAX_BULK_ROWS} productos por lote).`
      }
      footer={footer}
    >
      {summary ? (
        <div className={styles.doneBox}>
          <span className={styles.doneIcon}>
            <Check aria-hidden />
          </span>
          <p className={styles.doneTitle}>¡Catálogo actualizado!</p>
          <div className={styles.doneGrid}>
            <div className={styles.doneStat}>
              <strong className="num">{summary.created}</strong>
              <span>Creados</span>
            </div>
            <div className={styles.doneStat}>
              <strong className="num">{summary.updated}</strong>
              <span>Actualizados</span>
            </div>
            <div className={styles.doneStat}>
              <strong className="num">{summary.skipped}</strong>
              <span>Omitidos</span>
            </div>
          </div>

          {summary.failed.length > 0 && (
            <ul className={styles.failedList}>
              {summary.failed.map((f) => (
                <li key={`${f.rowNumber}-${f.name}`} className={styles.failedItem}>
                  Fila {f.rowNumber} ({f.name}): {f.error}
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : parsed ? (
        <>
          <div className={styles.previewHead}>
            <Pill tone="lime" size="md">
              {annotated.newCount} {annotated.newCount === 1 ? "nuevo" : "nuevos"}
            </Pill>
            {annotated.existingCount > 0 && (
              <Pill tone="blue" size="md">
                {annotated.existingCount} {annotated.existingCount === 1 ? "existente" : "existentes"}
              </Pill>
            )}
            {parsed.errorCount > 0 && (
              <Pill tone="coral" size="md">
                {parsed.errorCount} con error
              </Pill>
            )}
          </div>

          <p className={styles.detectedMeta}>
            {parsed.headerRowNumber && parsed.headerRowNumber > 1 ? `Encabezados en fila ${parsed.headerRowNumber} · ` : ""}
            Columnas: {parsed.detectedColumns.join(", ") || "Orden estándar"}
            {parsed.truncated ? ` · Se tomaron las primeras ${MAX_BULK_ROWS} filas.` : ""}
          </p>

          {importing && progress && (
            <div className={styles.progressBox} role="status">
              <div className={styles.progressHead}>
                <span>Guardando productos…</span>
                <span className="num">
                  {progress.done} / {progress.total} ({pct}%)
                </span>
              </div>
              <div className={styles.progressTrack}>
                <div className={styles.progressFill} style={{ width: `${pct}%` }} />
              </div>
            </div>
          )}

          {annotated.existingCount > 0 && !importing && (
            <div className={styles.optionsBox}>
              <div className={styles.optionRow}>
                <span className={styles.optionLabel}>Productos ya existentes</span>
                <div className={styles.seg} role="radiogroup" aria-label="Qué hacer con existentes">
                  <button
                    type="button"
                    role="radio"
                    aria-checked={onDuplicate === "update"}
                    className={cx(styles.segBtn, onDuplicate === "update" && styles.segBtnActive)}
                    onClick={() => setOnDuplicate("update")}
                  >
                    Actualizar
                  </button>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={onDuplicate === "skip"}
                    className={cx(styles.segBtn, onDuplicate === "skip" && styles.segBtnActive)}
                    onClick={() => setOnDuplicate("skip")}
                  >
                    Omitir
                  </button>
                </div>
              </div>

              {onDuplicate === "update" && annotated.existingHasStock && canAdjustStock && (
                <div className={styles.optionRow}>
                  <span className={styles.optionLabel}>Stock en existentes</span>
                  <div className={styles.seg} role="radiogroup" aria-label="Stock en existentes">
                    {(
                      [
                        { value: "ignore", label: "No cambiar" },
                        { value: "add", label: "Sumar" },
                        { value: "set", label: "Reemplazar" },
                      ] as Array<{ value: StockMode; label: string }>
                    ).map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        role="radio"
                        aria-checked={existingStockMode === opt.value}
                        className={cx(styles.segBtn, existingStockMode === opt.value && styles.segBtnActive)}
                        onClick={() => setExistingStockMode(opt.value)}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          <ul className={styles.previewList}>
            {annotated.visibleRows.map((r) => (
              <li key={r.rowNumber} className={cx(styles.previewRow, r.kind === "error" && styles.previewRowError)}>
                <div className={styles.previewMain}>
                  <span className={styles.previewName}>{r.name || `Fila ${r.rowNumber}`}</span>
                  {r.error ? (
                    <span className={styles.previewErrorText}>
                      Fila {r.rowNumber}: {r.error}
                    </span>
                  ) : (
                    <span className={styles.previewMeta}>
                      {r.category ?? "Sin categoría"}
                      {r.sku ? ` · ${r.sku}` : ""}
                      {r.cost > 0 ? ` · Costo ${formatUSD(r.cost)}` : ""}
                      {r.stock !== null ? ` · Cant. ${formatQty(r.stock)}` : ""}
                    </span>
                  )}
                </div>
                <div className={styles.previewRight}>
                  {!r.error && <span className={cx(styles.previewPrice, "num")}>{formatUSD(r.price)}</span>}
                  {r.kind === "error" ? (
                    <Pill tone="coral">Error</Pill>
                  ) : r.kind === "new" ? (
                    <Pill tone="lime">Nuevo</Pill>
                  ) : onDuplicate === "update" ? (
                    <Pill tone="blue">Actualizar</Pill>
                  ) : (
                    <Pill tone="neutral">Omitir</Pill>
                  )}
                </div>
              </li>
            ))}
            {annotated.hiddenValidCount > 0 && (
              <li className={styles.moreNote}>… y {annotated.hiddenValidCount} productos válidos más listos para importar.</li>
            )}
          </ul>

          {error && <p className={styles.error}>{error}</p>}
        </>
      ) : (
        <>
          <div className={styles.tabs} role="tablist" aria-label="Método de importación">
            <button
              type="button"
              role="tab"
              aria-selected={tab === "file"}
              className={cx(styles.tab, tab === "file" && styles.tabActive)}
              onClick={() => {
                setTab("file");
                setError(undefined);
              }}
            >
              <FileSpreadsheet aria-hidden />
              Subir Excel / CSV
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "paste"}
              className={cx(styles.tab, tab === "paste" && styles.tabActive)}
              onClick={() => {
                setTab("paste");
                setError(undefined);
              }}
            >
              <ClipboardPaste aria-hidden />
              Pegar tabla
            </button>
          </div>

          {tab === "file" ? (
            <>
              <label
                className={cx(styles.dropzone, dragging && styles.dropzoneDragging)}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragging(true);
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={handleDrop}
              >
                <input
                  ref={fileRef}
                  type="file"
                  accept=".xlsx,.csv,.tsv,.txt"
                  disabled={parsing}
                  onChange={(e) => handleFile(e.target.files?.[0])}
                />
                <span className={styles.dropIcon}>
                  <Upload aria-hidden />
                </span>
                <span className={styles.dropTitle}>
                  {parsing ? "Leyendo archivo…" : "Toca para elegir o arrastra tu archivo"}
                </span>
                <span className={styles.dropSub}>Excel (.xlsx) o CSV (hasta 4 MB)</span>
              </label>

              <div className={styles.templateRow}>
                <div className={styles.templateText}>
                  <strong>¿Primera vez importando?</strong>
                  <small>Descarga nuestra plantilla lista para abrir en Excel.</small>
                </div>
                <Button variant="soft" size="sm" icon={<Download />} onClick={downloadTemplate}>
                  Plantilla CSV
                </Button>
              </div>
            </>
          ) : (
            <textarea
              className={styles.pasteArea}
              placeholder={BULK_TEMPLATE_CSV}
              value={pasteText}
              onChange={(e) => {
                setPasteText(e.target.value);
                setError(undefined);
              }}
            />
          )}

          <p className={styles.columnsHint}>
            <strong>Columnas reconocidas:</strong> <strong>Nombre</strong> y <strong>Precio / Precio unitario</strong>{" "}
            (obligatorias), más Categoría, Costo unitario, Cant. / Stock, Stock mínimo, Código del producto / SKU y Notas.
            Si el archivo trae título o totales arriba, se saltan automáticamente.
          </p>

          {error && <p className={styles.error}>{error}</p>}
        </>
      )}
    </Sheet>
  );
}
