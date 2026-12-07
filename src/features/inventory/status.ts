import type { PillTone } from "@/components/ui/pill";
import type { InvProduct } from "./queries";

export type StockState = "combo" | "recipe" | "out" | "low" | "ok";

export function stockState(p: Pick<InvProduct, "stock" | "minStock" | "productType">): StockState {
  if (p.productType === "combo") {
    if (p.stock !== null && p.stock <= 0) return "out";
    if (p.stock !== null && p.minStock > 0 && p.stock <= p.minStock) return "low";
    return "combo";
  }
  if (p.stock === null) return "recipe";
  if (p.stock <= 0) return "out";
  if (p.minStock > 0 && p.stock <= p.minStock) return "low";
  return "ok";
}

const STATUS: Record<StockState, { label: string; tone: PillTone }> = {
  combo: { label: "Combo", tone: "blue" },
  recipe: { label: "Receta", tone: "blue" },
  out: { label: "Agotado", tone: "coral" },
  low: { label: "Stock bajo", tone: "amber" },
  ok: { label: "En stock", tone: "green" },
};

export function stockStatus(p: Pick<InvProduct, "stock" | "minStock" | "productType">) {
  return STATUS[stockState(p)];
}
