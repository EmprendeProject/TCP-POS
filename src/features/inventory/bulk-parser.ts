import { normalize } from "@/features/pos/cart";

export const MAX_BULK_ROWS = 500;

export type BulkProductRow = {
  rowNumber: number;
  name: string;
  category?: string;
  sku?: string;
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
};

export const BULK_TEMPLATE_CSV = [
  "nombre,categoria,precio_usd,costo_usd,stock,stock_minimo,sku",
  "Harina PAN 1kg,Víveres,1.50,1.10,40,10,7591001",
  "Refresco 1.5L,Bebidas,2.00,1.25,24,6,7591002",
  "Café molido 250g,Desayuno,4.50,3.10,15,5,CAF-250",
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

function detectDelimiter(sampleLine: string): string {
  const candidates = ["\t", ";", ","];
  let best = ",";
  let bestCount = 0;

  for (const delim of candidates) {
    let count = 0;
    let inQuotes = false;
    for (let i = 0; i < sampleLine.length; i++) {
      const ch = sampleLine[i];
      if (ch === '"') inQuotes = !inQuotes;
      else if (!inQuotes && ch === delim) count++;
    }
    if (count > bestCount) {
      bestCount = count;
      best = delim;
    }
  }
  return best;
}

/** Parsea CSV, TSV o texto pegado desde Excel/Google Sheets respetando comillas. */
export function parseDelimitedText(input: string): string[][] {
  const text = input.replace(/^\uFEFF/, "");
  const firstNonEmpty = text.split(/\r?\n/).find((l) => l.trim().length > 0);
  if (!firstNonEmpty) return [];

  const delim = detectDelimiter(firstNonEmpty);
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

type ColumnKey = "name" | "category" | "price" | "cost" | "stock" | "minStock" | "sku" | "imageUrl";

const HEADER_ALIASES: Record<ColumnKey, string[]> = {
  name: ["nombre", "producto", "nombre producto", "nombre del producto", "descripcion", "articulo", "item", "name", "product"],
  category: ["categoria", "rubro", "linea", "departamento", "familia", "grupo", "category"],
  price: ["precio", "precio usd", "precio venta", "precio de venta", "pvp", "venta", "price", "sale price", "sale price usd"],
  cost: ["costo", "costo usd", "costo unitario", "precio costo", "compra", "cost", "unit cost"],
  stock: ["stock", "stock inicial", "cantidad", "existencia", "existencias", "inventario", "unidades", "uds", "qty", "quantity"],
  minStock: ["stock minimo", "minimo", "min stock", "stock min", "min", "alerta", "minimo stock"],
  sku: ["sku", "codigo", "codigo de barras", "codigo barras", "barcode", "cod", "ref", "referencia", "code"],
  imageUrl: ["imagen", "foto", "url imagen", "image", "image url", "photo"],
};

function cleanHeader(raw: string): string {
  return normalize(raw)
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
  price: "Precio",
  cost: "Costo",
  stock: "Stock",
  minStock: "Stock mín.",
  sku: "SKU",
  imageUrl: "Foto",
};

/** Convierte una matriz de celdas en productos validados listos para previsualizar o importar. */
export function mapGridToBulkProducts(grid: string[][]): BulkParseResult {
  const nonEmpty = grid.filter((r) => r.some((c) => c.trim().length > 0));
  if (nonEmpty.length === 0) {
    return { rows: [], validCount: 0, errorCount: 0, truncated: false, detectedColumns: [] };
  }

  const firstRow = nonEmpty[0];
  const colIndex: Partial<Record<ColumnKey, number>> = {};
  for (let i = 0; i < firstRow.length; i++) {
    const matched = matchHeader(firstRow[i] ?? "");
    if (matched && colIndex[matched] === undefined) {
      colIndex[matched] = i;
    }
  }

  let dataStart = 1;
  // Si no se detectó fila de encabezados, aceptamos orden posicional estándar cuando hay precios numéricos.
  if (colIndex.name === undefined && colIndex.price === undefined) {
    dataStart = 0;
    const c1Num = Number.isFinite(parseFlexNumber(firstRow[1] ?? ""));
    const c2Num = Number.isFinite(parseFlexNumber(firstRow[2] ?? ""));
    if (c1Num && !c2Num) {
      // Formato corto: Nombre | Precio | Costo | Stock | Mínimo | SKU
      colIndex.name = 0;
      colIndex.price = 1;
      if (firstRow.length > 2) colIndex.cost = 2;
      if (firstRow.length > 3) colIndex.stock = 3;
      if (firstRow.length > 4) colIndex.minStock = 4;
      if (firstRow.length > 5) colIndex.sku = 5;
    } else {
      // Formato plantilla: Nombre | Categoría | Precio | Costo | Stock | Mínimo | SKU
      colIndex.name = 0;
      colIndex.category = 1;
      colIndex.price = 2;
      if (firstRow.length > 3) colIndex.cost = 3;
      if (firstRow.length > 4) colIndex.stock = 4;
      if (firstRow.length > 5) colIndex.minStock = 5;
      if (firstRow.length > 6) colIndex.sku = 6;
    }
  }

  const slice = nonEmpty.slice(dataStart);
  const truncated = slice.length > MAX_BULK_ROWS;
  const limited = slice.slice(0, MAX_BULK_ROWS);

  const rows: BulkProductRow[] = limited.map((cells, idx) => {
    const rowNumber = dataStart + idx + 1;
    const cell = (key: ColumnKey) => {
      const pos = colIndex[key];
      return pos !== undefined ? (cells[pos] ?? "").trim() : "";
    };

    const name = cell("name").slice(0, 120);
    const category = cell("category").slice(0, 60) || undefined;
    const sku = cell("sku").slice(0, 60) || undefined;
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
    else if (stock !== null && (!Number.isFinite(stock) || stock < 0)) error = "Stock inválido";
    else if (!Number.isFinite(minStock) || minStock < 0) error = "Stock mínimo inválido";

    return {
      rowNumber,
      name,
      category,
      sku,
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
  };
}
