import { round2 } from "@/lib/format";
import type { PosProduct } from "./queries";

export type CartLine = { productId: string; qty: number };
export type Cart = { lines: CartLine[]; discount: number };

export type CartAction =
  | { type: "add"; id: string }
  | { type: "dec"; id: string }
  | { type: "remove"; id: string }
  | { type: "discount"; value: number }
  | { type: "clear" }
  | { type: "load"; cart: Cart };

export const EMPTY_CART: Cart = { lines: [], discount: 0 };

export function cartReducer(state: Cart, action: CartAction): Cart {
  switch (action.type) {
    case "add": {
      const exists = state.lines.some((l) => l.productId === action.id);
      const lines = exists
        ? state.lines.map((l) => (l.productId === action.id ? { ...l, qty: l.qty + 1 } : l))
        : [...state.lines, { productId: action.id, qty: 1 }];
      return { ...state, lines };
    }
    case "dec": {
      const lines = state.lines
        .map((l) => (l.productId === action.id ? { ...l, qty: l.qty - 1 } : l))
        .filter((l) => l.qty > 0);
      return { lines, discount: lines.length ? state.discount : 0 };
    }
    case "remove": {
      const lines = state.lines.filter((l) => l.productId !== action.id);
      return { lines, discount: lines.length ? state.discount : 0 };
    }
    case "discount":
      return { ...state, discount: Math.max(action.value, 0) };
    case "clear":
      return EMPTY_CART;
    case "load":
      return action.cart;
  }
}

export type ResolvedLine = { product: PosProduct; qty: number; lineTotal: number };

export type CartTotals = {
  lines: ResolvedLine[];
  itemCount: number;
  subtotal: number;
  discount: number;
  total: number;
  totalVes: number;
};

export function computeTotals(cart: Cart, products: Map<string, PosProduct>, rate: number): CartTotals {
  const lines: ResolvedLine[] = [];
  for (const line of cart.lines) {
    const product = products.get(line.productId);
    if (product) lines.push({ product, qty: line.qty, lineTotal: round2(product.price * line.qty) });
  }
  const subtotal = round2(lines.reduce((s, l) => s + l.lineTotal, 0));
  const discount = round2(Math.min(cart.discount, subtotal));
  const total = round2(subtotal - discount);
  return {
    lines,
    itemCount: lines.reduce((s, l) => s + l.qty, 0),
    subtotal,
    discount,
    total,
    totalVes: round2(total * rate),
  };
}

/** Quita acentos y pasa a minúsculas para búsquedas. */
export function normalize(text: string): string {
  return text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}
