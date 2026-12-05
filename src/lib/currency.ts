export function roundMoney(value: number, decimals = 2): number {
  const factor = Math.pow(10, decimals);
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

export function usdToVes(usd: number, rate: number): number {
  if (!Number.isFinite(usd) || !Number.isFinite(rate) || rate <= 0) return 0;
  return roundMoney(usd * rate, 2);
}

export function vesToUsd(ves: number, rate: number): number {
  if (!Number.isFinite(ves) || !Number.isFinite(rate) || rate <= 0) return 0;
  return roundMoney(ves / rate, 4);
}

export function formatUSD(amount: number | string | null | undefined): string {
  const num = Number(amount ?? 0);
  const safe = Number.isFinite(num) ? num : 0;
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(safe);
}

export function formatVES(amount: number | string | null | undefined): string {
  const num = Number(amount ?? 0);
  const safe = Number.isFinite(num) ? num : 0;
  const formatted = new Intl.NumberFormat("es-VE", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(safe);
  return `Bs. ${formatted}`;
}

export function formatRate(rate: number | string | null | undefined): string {
  const num = Number(rate ?? 0);
  const safe = Number.isFinite(num) ? num : 0;
  return new Intl.NumberFormat("es-VE", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 4,
  }).format(safe);
}

export function formatQty(qty: number | string | null | undefined, unit = ""): string {
  const num = Number(qty ?? 0);
  const safe = Number.isFinite(num) ? num : 0;
  const formatted = new Intl.NumberFormat("es-VE", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(safe);
  return unit ? `${formatted} ${unit}` : formatted;
}

export function calcMarginPct(salePrice: number, cost: number): number {
  if (!Number.isFinite(salePrice) || salePrice <= 0) return 0;
  return roundMoney(((salePrice - cost) / salePrice) * 100, 1);
}

export function calcSuggestedPrice(cost: number, targetMarginPct: number): number {
  if (!Number.isFinite(cost) || cost <= 0) return 0;
  const margin = Math.min(Math.max(targetMarginPct, 1), 95) / 100;
  return roundMoney(cost / (1 - margin), 2);
}
