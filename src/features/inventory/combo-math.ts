/** Calcula cuántos combos completos se pueden armar con el stock disponible de sus componentes. */
export function computeComboAvailable(items: Array<{ quantity: number; stock: number | null }>): number | null {
  let minAvailable: number | null = null;
  for (const item of items) {
    if (item.stock === null || item.quantity <= 0) continue;
    const canMake = Math.floor((Math.max(item.stock, 0) + 1e-9) / item.quantity);
    minAvailable = minAvailable === null ? canMake : Math.min(minAvailable, canMake);
  }
  return minAvailable;
}
