/**
 * One rule for "can this be bought?", shared by the storefront, the card and
 * the cart so the three can never disagree.
 *
 * Stock lives on the variant (`product_variants.stock`); an option only
 * describes the piece and never limits a sale by itself.
 *
 * A variant may instead draw its stock from other variants of the same
 * product (see `productStudio.stock.util.ts`). Callers pass the *effective*
 * count in as `stock`, so the hidden/inactive rule below is unchanged and a
 * synced variant still sells out on its own status.
 *
 * Every helper here is pure, so a page and the cart cannot drift apart.
 */

/** The numbers that decide availability. */
export interface VariantTracking {
  stock: number;
  hideStock: boolean;
  status: "active" | "inactive";
}

export type StockLevel = "in-stock" | "low-stock" | "out-of-stock";

/**
 * How many of this variant may still be sold.
 *
 * A hidden or switched-off variant is sold out; otherwise the effective count
 * rules — the synced total when the variant has sources, its own stock when not.
 *
 * @param variant - The variant's stock, stock visibility and status
 * @returns {number} Units that may be sold (0 = sold out)
 */
export function availableUnits(variant: VariantTracking): number {
  if (variant.status !== "active" || variant.hideStock) return 0;
  return Math.max(0, variant.stock);
}

/** Cart and checkout treat anything above zero as orderable. */
export function isBuyable(units: number): boolean {
  return units > 0;
}

/** The storefront badge: none, "low stock" or "sold out". */
export function stockLevel(units: number, lowAt = 5): StockLevel {
  if (units <= 0) return "out-of-stock";
  if (units <= lowAt) return "low-stock";
  return "in-stock";
}
