import type { PillTone } from "@/components/ui/pill";
import type { InvProduct } from "./queries";

export type StockState = "recipe" | "out" | "low" | "ok";

export function stockState(p: Pick<InvProduct, "stock" | "minStock">): StockState {
  if (p.stock === null) return "recipe";
  if (p.stock <= 0) return "out";
  if (p.minStock > 0 && p.stock <= p.minStock) return "low";
  return "ok";
}

const STATUS: Record<StockState, { label: string; tone: PillTone }> = {
  recipe: { label: "Receta", tone: "blue" },
  out: { label: "Agotado", tone: "coral" },
  low: { label: "Stock bajo", tone: "amber" },
  ok: { label: "En stock", tone: "green" },
};

export function stockStatus(p: Pick<InvProduct, "stock" | "minStock">) {
  return STATUS[stockState(p)];
}
