import { inflateRawSync } from "zlib";

/**
 * Lector ligero de archivos Excel `.xlsx` sin dependencias externas.
 * Lee el directorio central ZIP, extrae `sharedStrings.xml` y la primera hoja.
 */
function extractZipEntries(buf: Buffer): Map<string, Buffer> {
  // Buscar End of Central Directory (PK\x05\x06) desde el final
  let eocdOffset = -1;
  const minOffset = Math.max(0, buf.length - 65557);
  for (let i = buf.length - 22; i >= minOffset; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) {
    throw new Error("El archivo no es un Excel .xlsx válido.");
  }

  const totalEntries = buf.readUInt16LE(eocdOffset + 10);
  const cdOffset = buf.readUInt32LE(eocdOffset + 16);
  const entries = new Map<string, Buffer>();

  let pos = cdOffset;
  for (let n = 0; n < totalEntries; n++) {
    if (pos + 46 > buf.length || buf.readUInt32LE(pos) !== 0x02014b50) break;
    const compression = buf.readUInt16LE(pos + 10);
    const compressedSize = buf.readUInt32LE(pos + 20);
    const nameLen = buf.readUInt16LE(pos + 28);
    const extraLen = buf.readUInt16LE(pos + 30);
    const commentLen = buf.readUInt16LE(pos + 32);
    const localHeaderOffset = buf.readUInt32LE(pos + 42);
    const name = buf.toString("utf8", pos + 46, pos + 46 + nameLen);
    pos += 46 + nameLen + extraLen + commentLen;

    if (
      !name.startsWith("xl/") ||
      (!name.endsWith(".xml") && !name.endsWith(".rels"))
    ) {
      continue;
    }

    if (localHeaderOffset + 30 > buf.length || buf.readUInt32LE(localHeaderOffset) !== 0x04034b50) {
      continue;
    }
    const localNameLen = buf.readUInt16LE(localHeaderOffset + 26);
    const localExtraLen = buf.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const compressed = buf.subarray(dataStart, dataStart + compressedSize);

    if (compression === 0) {
      entries.set(name, compressed);
    } else if (compression === 8) {
      entries.set(name, inflateRawSync(compressed));
    }
  }

  return entries;
}

function decodeXmlEntities(text: string): string {
  return text
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

function parseSharedStrings(xml: string): string[] {
  const strings: string[] = [];
  const siRegex = /<si\b[^>]*>([\s\S]*?)<\/si>/g;
  let match: RegExpExecArray | null;
  while ((match = siRegex.exec(xml)) !== null) {
    const body = match[1];
    const parts: string[] = [];
    const tRegex = /<t\b[^>]*>([\s\S]*?)<\/t>/g;
    let tMatch: RegExpExecArray | null;
    while ((tMatch = tRegex.exec(body)) !== null) {
      parts.push(decodeXmlEntities(tMatch[1]));
    }
    strings.push(parts.join(""));
  }
  return strings;
}

function colRefToIndex(ref: string): number {
  const letters = ref.replace(/\d+$/, "").toUpperCase();
  let col = 0;
  for (let i = 0; i < letters.length; i++) {
    col = col * 26 + (letters.charCodeAt(i) - 64);
  }
  return Math.max(col - 1, 0);
}

function resolveFirstSheetPath(entries: Map<string, Buffer>): string | null {
  const workbookXml = entries.get("xl/workbook.xml")?.toString("utf8");
  const relsXml = entries.get("xl/_rels/workbook.xml.rels")?.toString("utf8");

  if (workbookXml && relsXml) {
    const firstSheetMatch = /<sheet\b[^>]*r:id="([^"]+)"/.exec(workbookXml);
    if (firstSheetMatch) {
      const rId = firstSheetMatch[1];
      const relRegex = new RegExp(`<Relationship\\b[^>]*Id="${rId}"[^>]*Target="([^"]+)"`);
      const relMatch = relRegex.exec(relsXml);
      if (relMatch) {
        const target = relMatch[1].replace(/^\/+/, "");
        const full = target.startsWith("xl/") ? target : `xl/${target}`;
        if (entries.has(full)) return full;
      }
    }
  }

  if (entries.has("xl/worksheets/sheet1.xml")) return "xl/worksheets/sheet1.xml";
  for (const key of entries.keys()) {
    if (key.startsWith("xl/worksheets/sheet") && key.endsWith(".xml")) return key;
  }
  return null;
}

export function readXlsxGrid(buffer: Buffer): string[][] {
  const entries = extractZipEntries(buffer);
  const sheetPath = resolveFirstSheetPath(entries);
  if (!sheetPath) {
    throw new Error("No se encontró ninguna hoja de cálculo en el archivo .xlsx.");
  }

  const sharedBuf = entries.get("xl/sharedStrings.xml");
  const shared = sharedBuf ? parseSharedStrings(sharedBuf.toString("utf8")) : [];
  const sheetXml = entries.get(sheetPath)!.toString("utf8");

  const grid: string[][] = [];
  const rowRegex = /<row\b[^>]*>([\s\S]*?)<\/row>/g;
  let rowMatch: RegExpExecArray | null;

  while ((rowMatch = rowRegex.exec(sheetXml)) !== null) {
    const rowBody = rowMatch[1];
    const row: string[] = [];
    const cellRegex = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
    let cellMatch: RegExpExecArray | null;
    let fallbackCol = 0;

    while ((cellMatch = cellRegex.exec(rowBody)) !== null) {
      const attrs = cellMatch[1];
      const content = cellMatch[2] ?? "";
      const refMatch = /\br="([A-Za-z]+\d+)"/.exec(attrs);
      const typeMatch = /\bt="([^"]+)"/.exec(attrs);
      const col = refMatch ? colRefToIndex(refMatch[1]) : fallbackCol;
      fallbackCol = col + 1;

      let value = "";
      const cellType = typeMatch?.[1];
      if (cellType === "s") {
        const vMatch = /<v[^>]*>([\s\S]*?)<\/v>/.exec(content);
        const idx = vMatch ? Number(vMatch[1].trim()) : NaN;
        value = Number.isInteger(idx) && shared[idx] !== undefined ? shared[idx] : "";
      } else if (cellType === "inlineStr") {
        const parts: string[] = [];
        const tRegex = /<t\b[^>]*>([\s\S]*?)<\/t>/g;
        let tMatch: RegExpExecArray | null;
        while ((tMatch = tRegex.exec(content)) !== null) {
          parts.push(decodeXmlEntities(tMatch[1]));
        }
        value = parts.join("");
      } else {
        const vMatch = /<v[^>]*>([\s\S]*?)<\/v>/.exec(content);
        value = vMatch ? decodeXmlEntities(vMatch[1]) : "";
      }

      while (row.length < col) row.push("");
      row[col] = value.trim();
    }

    if (row.some((v) => v.length > 0)) {
      grid.push(row);
    }
  }

  return grid;
}
