export const TIME_ZONE = "America/Caracas";
// Venezuela no usa horario de verano: el offset es fijo.
const TZ_OFFSET = "-04:00";

const usd = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const decimals2 = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const upTo2 = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });

/** "1,234.5" → "1.234,5". Se parte de en-US porque es estable en todos los motores. */
function toVenezuelan(text: string): string {
  return text.replace(/[,.]/g, (c) => (c === "," ? "." : ","));
}

function toNumber(value: number | string | null | undefined): number {
  const n = Number(value ?? 0);
  return Number.isFinite(n) ? n : 0;
}

export function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function formatUSD(value: number | string | null | undefined): string {
  return usd.format(toNumber(value));
}

export function formatVES(value: number | string | null | undefined): string {
  return `Bs ${toVenezuelan(decimals2.format(toNumber(value)))}`;
}

export function formatMoney(value: number | string | null | undefined, currency: "USD" | "VES"): string {
  return currency === "USD" ? formatUSD(value) : formatVES(value);
}

export function formatRate(value: number | string | null | undefined): string {
  return toVenezuelan(decimals2.format(toNumber(value)));
}

export function formatQty(value: number | string | null | undefined): string {
  return toVenezuelan(upTo2.format(toNumber(value)));
}

export function formatPct(value: number): string {
  const sign = value > 0 ? "+" : "";
  return `${sign}${Math.round(value)}%`;
}

/*
 * Fechas y horas: se arman a mano a partir de partes numéricas para que el texto sea idéntico
 * en el servidor (Node) y en el navegador. Cada motor trae su propia versión de ICU y difieren
 * en detalles invisibles (p. ej. "a. m." con espacio fino U+202F), lo que rompe la hidratación.
 */
const WEEKDAYS_SHORT = ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"];
const WEEKDAYS_LONG = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
const MONTHS_SHORT = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sept", "oct", "nov", "dic"];
const MONTHS_LONG = [
  "enero", "febrero", "marzo", "abril", "mayo", "junio",
  "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre",
];

const partsFormat = new Intl.DateTimeFormat("en-US", {
  timeZone: TIME_ZONE,
  year: "numeric",
  month: "numeric",
  day: "numeric",
  hour: "numeric",
  minute: "numeric",
  hourCycle: "h23",
});

type LocalParts = { year: number; month: number; day: number; hour: number; minute: number; weekday: number };

/** Partes de la fecha en la hora de Caracas (month 0-11, weekday 0 = domingo). */
function localParts(value: Date | string): LocalParts {
  const date = typeof value === "string" ? new Date(value) : value;
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    Number(partsFormat.formatToParts(date).find((p) => p.type === type)?.value ?? 0);
  const year = get("year");
  const month = get("month") - 1;
  const day = get("day");
  return {
    year,
    month,
    day,
    hour: get("hour") % 24,
    minute: get("minute"),
    weekday: new Date(Date.UTC(year, month, day)).getUTCDay(),
  };
}

/** "3:05 p. m." */
export function formatTime(iso: string): string {
  const { hour, minute } = localParts(iso);
  const h12 = hour % 12 || 12;
  return `${h12}:${String(minute).padStart(2, "0")} ${hour < 12 ? "a. m." : "p. m."}`;
}

/** "sáb, 5 dic" */
export function formatDay(iso: string): string {
  const { weekday, day, month } = localParts(iso);
  return `${WEEKDAYS_SHORT[weekday]}, ${day} ${MONTHS_SHORT[month]}`;
}

/** "Domingo, 6 de diciembre" */
export function formatLongDate(date: Date = new Date()): string {
  const { weekday, day, month } = localParts(date);
  const text = `${WEEKDAYS_LONG[weekday]}, ${day} de ${MONTHS_LONG[month]}`;
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** "lun" */
export function weekdayShort(date: Date): string {
  return WEEKDAYS_SHORT[localParts(date).weekday];
}

/** Fecha YYYY-MM-DD en la zona horaria del negocio. */
export function dayKey(date: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

/** Inicio del día (00:00 hora de Caracas) de hace `daysAgo` días. */
export function startOfDay(daysAgo = 0): Date {
  const start = new Date(`${dayKey(new Date())}T00:00:00${TZ_OFFSET}`);
  start.setUTCDate(start.getUTCDate() - daysAgo);
  return start;
}

export function greeting(date: Date = new Date()): string {
  const { hour } = localParts(date);
  if (hour < 12) return "Buenos días";
  if (hour < 19) return "Buenas tardes";
  return "Buenas noches";
}

/** UUID v4 que también funciona fuera de contextos seguros (p. ej. http://192.168.x.x en el teléfono). */
export function uuid(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function" && globalThis.isSecureContext) {
    return crypto.randomUUID();
  }
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
