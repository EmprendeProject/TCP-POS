import { round2 } from "@/lib/format";

const BCV_ENDPOINT = "https://ve.dolarapi.com/v1/dolares/oficial";
const USDT_ENDPOINT = "https://criptoya.com/api/binancep2p/usdt/ves";
const REQUEST_TIMEOUT_MS = 6000;

export const AUTO_RATE_CONFIG_KEY = "exchange_rate_auto";
export const AUTO_RATE_INTERVALS = [5, 15, 30, 60] as const;

export type AutoRateSource = "bcv" | "usdt";
export type AutoRateInterval = (typeof AUTO_RATE_INTERVALS)[number];

export type AutoRateConfig = {
  enabled: boolean;
  source: AutoRateSource;
  intervalMinutes: AutoRateInterval;
};

export const DEFAULT_AUTO_RATE_CONFIG: AutoRateConfig = {
  enabled: true,
  source: "bcv",
  intervalMinutes: 5,
};

export function parseAutoRateConfig(raw: unknown): AutoRateConfig {
  if (!raw || typeof raw !== "object") return DEFAULT_AUTO_RATE_CONFIG;
  const obj = raw as Record<string, unknown>;
  const enabled = typeof obj.enabled === "boolean" ? obj.enabled : DEFAULT_AUTO_RATE_CONFIG.enabled;
  const source: AutoRateSource = obj.source === "usdt" ? "usdt" : "bcv";
  const intervalNum = Number(obj.intervalMinutes);
  const intervalMinutes = (AUTO_RATE_INTERVALS.includes(intervalNum as AutoRateInterval)
    ? intervalNum
    : DEFAULT_AUTO_RATE_CONFIG.intervalMinutes) as AutoRateInterval;
  return { enabled, source, intervalMinutes };
}

export type LiveRateQuote = {
  rate: number;
  updatedAt: string | null;
};

export type LiveRates = {
  bcv: LiveRateQuote | null;
  usdt: LiveRateQuote | null;
  gapPct: number | null;
  fetchedAt: string;
};

function positiveNumber(value: unknown): number | null {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : null;
}

async function fetchJson<T>(url: string): Promise<T | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      cache: "no-store",
      headers: { Accept: "application/json" },
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Dólar BCV (oficial) desde DolarAPI (`promedio`). */
export async function fetchTasaBCV(): Promise<LiveRateQuote | null> {
  const data = await fetchJson<{ promedio?: unknown; fechaActualizacion?: unknown }>(BCV_ENDPOINT);
  const rate = positiveNumber(data?.promedio);
  if (rate === null) return null;
  return {
    rate: round2(rate),
    updatedAt: typeof data?.fechaActualizacion === "string" ? data.fechaActualizacion : null,
  };
}

/** USDT (Binance P2P a VES) desde CriptoYa: promedio entre `ask` y `bid`, o el que esté disponible. */
export async function fetchTasaUSDT(): Promise<LiveRateQuote | null> {
  const data = await fetchJson<{ ask?: unknown; bid?: unknown; time?: unknown }>(USDT_ENDPOINT);
  const ask = positiveNumber(data?.ask);
  const bid = positiveNumber(data?.bid);

  let raw: number | null = null;
  if (ask !== null && bid !== null) raw = (ask + bid) / 2;
  else raw = ask ?? bid;

  if (raw === null) return null;

  const ts = positiveNumber(data?.time);
  return {
    rate: round2(raw),
    updatedAt: ts !== null ? new Date(ts * 1000).toISOString() : null,
  };
}

/** Consulta BCV y USDT en paralelo y calcula la brecha porcentual entre ambos. */
export async function fetchLiveRates(): Promise<LiveRates> {
  const [bcv, usdt] = await Promise.all([fetchTasaBCV(), fetchTasaUSDT()]);
  const gapPct = bcv && usdt ? ((usdt.rate - bcv.rate) / bcv.rate) * 100 : null;
  return {
    bcv,
    usdt,
    gapPct,
    fetchedAt: new Date().toISOString(),
  };
}
