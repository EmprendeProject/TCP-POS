import { round2 } from "@/lib/format";
import type { PosProduct } from "./queries";

export const IVA_RATE = 0.16;

export type CartLine = { productId: string; qty: number };
export type Cart = { lines: CartLine[]; discount: number; includeIva: boolean };

export type CartAction =
  | { type: "add"; id: string }
  | { type: "dec"; id: string }
  | { type: "remove"; id: string }
  | { type: "discount"; value: number }
  | { type: "toggleIva"; value?: boolean }
  | { type: "clear" }
  | { type: "load"; cart: Cart };

export const EMPTY_CART: Cart = { lines: [], discount: 0, includeIva: false };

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
      return { ...state, lines, discount: lines.length ? state.discount : 0 };
    }
    case "remove": {
      const lines = state.lines.filter((l) => l.productId !== action.id);
      return { ...state, lines, discount: lines.length ? state.discount : 0 };
    }
    case "discount":
      return { ...state, discount: Math.max(action.value, 0) };
    case "toggleIva":
      return { ...state, includeIva: action.value ?? !state.includeIva };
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
  base: number;
  iva: number;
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
  const base = round2(subtotal - discount);
  const iva = cart.includeIva ? round2(base * IVA_RATE) : 0;
  const total = round2(base + iva);
  return {
    lines,
    itemCount: lines.reduce((s, l) => s + l.qty, 0),
    subtotal,
    discount,
    base,
    iva,
    total,
    totalVes: round2(total * rate),
  };
}

/** Quita acentos y pasa a minúsculas para búsquedas. */
export function normalize(text: string): string {
  return text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}

/**
 * Calcula cuántas unidades físicas de cada producto base están comprometidas
 * en el carrito actual (sumando ventas individuales + componentes de combos).
 */
export function computeReservedByProductId(lines: CartLine[], products: Map<string, PosProduct>): Map<string, number> {
  const reserved = new Map<string, number>();
  for (const line of lines) {
    const product = products.get(line.productId);
    if (!product) continue;
    if (product.isCombo && product.comboItems.length > 0) {
      for (const ci of product.comboItems) {
        if (ci.stock === null) continue;
        reserved.set(ci.productId, round4((reserved.get(ci.productId) ?? 0) + ci.quantity * line.qty));
      }
    } else if (product.stock !== null) {
      reserved.set(product.id, round4((reserved.get(product.id) ?? 0) + line.qty));
    }
  }
  return reserved;
}

/** Calcula cuántas unidades adicionales de un producto o combo se pueden agregar hoy según lo ya reservado. */
export function computeRemainingStock(product: PosProduct, reservedById: Map<string, number>): number | null {
  if (product.isCombo) {
    let minLeft: number | null = null;
    for (const ci of product.comboItems) {
      if (ci.stock === null || ci.quantity <= 0) continue;
      const avail = Math.max(ci.stock - (reservedById.get(ci.productId) ?? 0), 0);
      const canMake = Math.floor((avail + 1e-9) / ci.quantity);
      minLeft = minLeft === null ? canMake : Math.min(minLeft, canMake);
    }
    return minLeft;
  }
  if (product.stock === null) return null;
  return Math.max(round4(product.stock - (reservedById.get(product.id) ?? 0)), 0);
}

/** Devuelve el componente o producto que impide sumar 1 unidad más al carrito, o null si alcanza el stock. */
export function findStockBlocker(
  product: PosProduct,
  reservedById: Map<string, number>
): { name: string; outOfStock: boolean } | null {
  if (product.isCombo) {
    for (const ci of product.comboItems) {
      if (ci.stock === null || ci.quantity <= 0) continue;
      const used = reservedById.get(ci.productId) ?? 0;
      if (used + ci.quantity > ci.stock + 1e-9) {
        return { name: ci.name, outOfStock: ci.stock + 1e-9 < ci.quantity };
      }
    }
    return null;
  }
  if (product.stock !== null) {
    const used = reservedById.get(product.id) ?? 0;
    if (used + 1 > product.stock + 1e-9) {
      return { name: product.name, outOfStock: product.stock <= 0 };
    }
  }
  return null;
}
