export const MAX_BULK_ROWS = 1000;

function normalizeText(text: string): string {
  return text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

export type BulkProductRow = {
  rowNumber: number;
  name: string;
  category?: string;
  sku?: string;
  notes?: string;
  imageUrl?: string;
  price: number;
  cost: number;
  stock: number | null;
  minStock: number;
  error?: string;
};

export type BulkParseResult = {
  rows: BulkProductRow[];
  validCount: number;
  errorCount: number;
  truncated: boolean;
  detectedColumns: string[];
  headerRowNumber: number | null;
};

export const BULK_TEMPLATE_CSV = [
  "nombre,categoria,precio_unitario,costo_unitario,cant,stock_minimo,codigo_del_producto,notas",
  "Harina PAN 1kg,Víveres,1.50,1.10,40,10,7591001,Presentación tradicional",
  "Refresco 1.5L,Bebidas,2.00,1.25,24,6,7591002,",
  "Café molido 250g,Desayuno,4.50,3.10,15,5,CAF-250,",
].join("\n");

function parseFlexNumber(raw: string): number {
  const value = raw.trim().replace(/\s/g, "").replace(/^\$|^usd\.?|^bs\.?/i, "");
  if (!value) return NaN;
  const lastComma = value.lastIndexOf(",");
  const lastDot = value.lastIndexOf(".");
  let normalized = value;
  if (lastComma > lastDot) {
    normalized = value.replace(/\./g, "").replace(",", ".");
  } else if (lastDot > lastComma) {
    if (lastComma !== -1) normalized = value.replace(/,/g, "");
    else if (value.indexOf(".") !== lastDot) normalized = value.replace(/\./g, "");
  }
  return /^-?\d*\.?\d+$/.test(normalized) ? Number(normalized) : NaN;
}

function countDelimOutsideQuotes(line: string, delim: string): number {
  let count = 0;
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') inQuotes = !inQuotes;
    else if (!inQuotes && ch === delim) count++;
  }
  return count;
}

/**
 * Detecta el delimitador inspeccionando hasta las primeras 25 líneas no vacías
 * (soporta reportes con filas de título/resumen arriba y decimales con coma).
 */
function detectDelimiter(text: string): string {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0)
    .slice(0, 25);

  if (lines.length === 0) return ",";

  const candidates = ["\t", ";", ","];
  let best = ",";
  let bestScore = -1;

  for (const delim of candidates) {
    const counts = lines.map((l) => countDelimOutsideQuotes(l, delim)).filter((c) => c > 0);
    if (counts.length === 0) continue;
    // Priorizamos el delimitador que aparezca consistentemente con más columnas (p. ej. encabezado + filas).
    const maxCols = Math.max(...counts);
    const total = counts.reduce((sum, c) => sum + c, 0);
    const score = maxCols * 100 + total;
    if (score > bestScore) {
      bestScore = score;
      best = delim;
    }
  }
  return best;
}

/** Parsea CSV, TSV o texto pegado desde Excel/Google Sheets respetando comillas y saltos de línea internos. */
export function parseDelimitedText(input: string): string[][] {
  const text = input.replace(/^\uFEFF/, "");
  if (!text.trim()) return [];

  const delim = detectDelimiter(text);
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delim) {
      row.push(cell.trim());
      cell = "";
    } else if (ch === "\r" || ch === "\n") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell.trim());
      if (row.some((v) => v.length > 0)) rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += ch;
    }
  }

  row.push(cell.trim());
  if (row.some((v) => v.length > 0)) rows.push(row);
  return rows;
}

type ColumnKey = "name" | "category" | "price" | "cost" | "stock" | "minStock" | "sku" | "notes" | "imageUrl";

const HEADER_ALIASES: Record<ColumnKey, string[]> = {
  name: [
    "nombre",
    "producto",
    "nombre producto",
    "nombre del producto",
    "articulo",
    "item",
    "name",
    "product",
  ],
  category: ["categoria", "rubro", "linea", "departamento", "familia", "grupo", "category"],
  price: [
    "precio unitario",
    "precio",
    "precio usd",
    "precio venta",
    "precio de venta",
    "pvp",
    "venta",
    "price",
    "unit price",
    "sale price",
    "sale price usd",
  ],
  cost: [
    "costo unitario",
    "costo",
    "costo usd",
    "precio costo",
    "compra",
    "cost",
    "unit cost",
  ],
  stock: [
    "cant",
    "cantidad",
    "stock",
    "stock inicial",
    "existencia",
    "existencias",
    "inventario",
    "unidades",
    "uds",
    "qty",
    "quantity",
  ],
  minStock: ["stock minimo", "minimo", "min stock", "stock min", "min", "alerta", "minimo stock"],
  sku: [
    "codigo del producto",
    "codigo producto",
    "sku",
    "codigo",
    "codigo de barras",
    "codigo barras",
    "barcode",
    "cod",
    "ref",
    "referencia",
    "code",
  ],
  notes: ["notas", "nota", "descripcion", "observaciones", "detalle", "notes", "description"],
  imageUrl: ["imagen", "foto", "url imagen", "image", "image url", "photo"],
};

function cleanHeader(raw: string): string {
  return normalizeText(raw)
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function matchHeader(raw: string): ColumnKey | null {
  const cleaned = cleanHeader(raw);
  if (!cleaned) return null;
  for (const key of Object.keys(HEADER_ALIASES) as ColumnKey[]) {
    if (HEADER_ALIASES[key].includes(cleaned)) return key;
  }
  return null;
}

const COLUMN_LABELS: Record<ColumnKey, string> = {
  name: "Nombre",
  category: "Categoría",
  price: "Precio unitario",
  cost: "Costo unitario",
  stock: "Cantidad / Stock",
  minStock: "Stock mín.",
  sku: "Código / SKU",
  notes: "Notas",
  imageUrl: "Foto",
};

/**
 * Busca la fila de encabezados real dentro de las primeras 30 filas no vacías
 * (soporta exportaciones con banner del negocio / fecha / totales arriba).
 */
function findHeaderRow(rows: string[][]): { index: number; colIndex: Partial<Record<ColumnKey, number>> } | null {
  const limit = Math.min(rows.length, 30);
  let bestIndex = -1;
  let bestMap: Partial<Record<ColumnKey, number>> = {};
  let bestScore = 0;

  for (let r = 0; r < limit; r++) {
    const cells = rows[r];
    const map: Partial<Record<ColumnKey, number>> = {};
    for (let c = 0; c < cells.length; c++) {
      const matched = matchHeader(cells[c] ?? "");
      if (matched && map[matched] === undefined) {
        map[matched] = c;
      }
    }
    const keys = Object.keys(map) as ColumnKey[];
    if (keys.length === 0) continue;

    // Prioriza fuertemente una fila que tenga al menos `name` + `price` o múltiples encabezados.
    const hasNameAndPrice = map.name !== undefined && map.price !== undefined;
    const score = keys.length + (hasNameAndPrice ? 10 : 0);
    if (score > bestScore && (hasNameAndPrice || keys.length >= 2)) {
      bestScore = score;
      bestIndex = r;
      bestMap = map;
    }
  }

  return bestIndex >= 0 ? { index: bestIndex, colIndex: bestMap } : null;
}

/** Convierte una matriz de celdas en productos validados listos para previsualizar o importar. */
export function mapGridToBulkProducts(grid: string[][]): BulkParseResult {
  const nonEmpty = grid.filter((r) => r.some((c) => c.trim().length > 0));
  if (nonEmpty.length === 0) {
    return { rows: [], validCount: 0, errorCount: 0, truncated: false, detectedColumns: [], headerRowNumber: null };
  }

  const headerFound = findHeaderRow(nonEmpty);
  let colIndex: Partial<Record<ColumnKey, number>> = {};
  let dataStart = 0;
  let headerRowNumber: number | null = null;

  if (headerFound) {
    colIndex = headerFound.colIndex;
    dataStart = headerFound.index + 1;
    headerRowNumber = headerFound.index + 1;
  } else {
    // Sin encabezados: orden posicional estándar cuando hay precios numéricos.
    const firstRow = nonEmpty[0];
    const c1Num = Number.isFinite(parseFlexNumber(firstRow[1] ?? ""));
    const c2Num = Number.isFinite(parseFlexNumber(firstRow[2] ?? ""));
    if (c1Num && !c2Num) {
      colIndex.name = 0;
      colIndex.price = 1;
      if (firstRow.length > 2) colIndex.cost = 2;
      if (firstRow.length > 3) colIndex.stock = 3;
      if (firstRow.length > 4) colIndex.minStock = 4;
      if (firstRow.length > 5) colIndex.sku = 5;
    } else {
      colIndex.name = 0;
      colIndex.category = 1;
      colIndex.price = 2;
      if (firstRow.length > 3) colIndex.cost = 3;
      if (firstRow.length > 4) colIndex.stock = 4;
      if (firstRow.length > 5) colIndex.minStock = 5;
      if (firstRow.length > 6) colIndex.sku = 6;
    }
  }

  // Filtramos posibles filas de pie/totales donde no hay nombre ni precio ni SKU.
  const dataRows = nonEmpty.slice(dataStart).filter((cells) => {
    const get = (k: ColumnKey) => (colIndex[k] !== undefined ? (cells[colIndex[k]!] ?? "").trim() : "");
    return Boolean(get("name") || get("sku") || get("price"));
  });

  const truncated = dataRows.length > MAX_BULK_ROWS;
  const limited = dataRows.slice(0, MAX_BULK_ROWS);

  const rows: BulkProductRow[] = limited.map((cells, idx) => {
    const rowNumber = dataStart + idx + 1;
    const cell = (key: ColumnKey) => {
      const pos = colIndex[key];
      return pos !== undefined ? (cells[pos] ?? "").trim() : "";
    };

    const name = cell("name").replace(/\s+/g, " ").slice(0, 120);
    const category = cell("category").replace(/\s+/g, " ").slice(0, 60) || undefined;
    const sku = cell("sku").slice(0, 60) || undefined;
    const notes = cell("notes").replace(/\s+/g, " ").slice(0, 400) || undefined;
    const imageUrlRaw = cell("imageUrl").slice(0, 1000);
    const imageUrl = /^https?:\/\/.+/i.test(imageUrlRaw) ? imageUrlRaw : undefined;
    const priceRaw = cell("price");
    const costRaw = cell("cost");
    const stockRaw = cell("stock");
    const minStockRaw = cell("minStock");

    const price = parseFlexNumber(priceRaw);
    const cost = costRaw ? parseFlexNumber(costRaw) : 0;
    const stock = stockRaw ? parseFlexNumber(stockRaw) : null;
    const minStock = minStockRaw ? parseFlexNumber(minStockRaw) : 0;

    let error: string | undefined;
    if (name.length < 2) error = "Falta el nombre del producto";
    else if (!priceRaw || !Number.isFinite(price) || price < 0) error = "Precio inválido";
    else if (!Number.isFinite(cost) || cost < 0) error = "Costo inválido";
    else if (stock !== null && (!Number.isFinite(stock) || stock < 0)) error = "Cantidad / stock inválido";
    else if (!Number.isFinite(minStock) || minStock < 0) error = "Stock mínimo inválido";

    return {
      rowNumber,
      name,
      category,
      sku,
      notes,
      imageUrl,
      price: Number.isFinite(price) && price >= 0 ? Math.round(price * 100) / 100 : 0,
      cost: Number.isFinite(cost) && cost >= 0 ? Math.round(cost * 100) / 100 : 0,
      stock: stock !== null && Number.isFinite(stock) && stock >= 0 ? Math.round(stock * 100) / 100 : null,
      minStock: Number.isFinite(minStock) && minStock >= 0 ? Math.round(minStock * 100) / 100 : 0,
      error,
    };
  });

  const validCount = rows.filter((r) => !r.error).length;
  const detectedColumns = (Object.keys(colIndex) as ColumnKey[]).map((k) => COLUMN_LABELS[k]);

  return {
    rows,
    validCount,
    errorCount: rows.length - validCount,
    truncated,
    detectedColumns,
    headerRowNumber,
  };
}
