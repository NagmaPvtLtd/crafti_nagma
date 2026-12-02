/**
 * One rule for "can this be bought?", shared by the storefront, the card and
 * the cart so the three can never disagree.
 *
 * Stock normally lives on the variant (`product_variants.stock`). An option that
 * is only a *choice* — "Set of 3", "Gift wrap" — sets `tracks_stock = FALSE`
 * and hands the decision to another option, usually the colour. When that
 * tracking option keeps its own count (`product_option_values.stock`), the
 * colour decides for every pack built on top of it, so "Red is sold out" is
 * written once instead of being zeroed on each pack by hand.
 *
 * Every helper here is pure. The SQL lives in `cart.util.ts`
 * (`readVariantUnits`) and is applied through these functions.
 */

/** A `product_options` row, narrowed to what availability needs. */
export interface OptionTracking {
  /** `product_options.id` */
  id: string;
  name: string;
  /** FALSE = this option never blocks a sale by itself. */
  tracksStock: boolean;
}

/** A `product_option_values` row, narrowed to what availability needs. */
export interface ValueTracking {
  /** `product_option_values.id` */
  id: string;
  optionId: string;
  value: string;
  /** Pieces left for this value, or NULL when it keeps no count of its own. */
  stock: number | null;
  /** Hidden means "reads as sold out" while the real count stays as entered. */
  hideStock: boolean;
}

/** A variant's own numbers. */
export interface VariantTracking {
  stock: number;
  hideStock: boolean;
  status: "active" | "inactive";
}

/**
 * The highest number this module will report. `Number.MAX_SAFE_INTEGER` keeps
 * "no limit" out of `Infinity`, so it survives JSON and number formatting.
 */
export const UNLIMITED_STOCK = Number.MAX_SAFE_INTEGER;

/**
 * What one option adds to the availability check.
 *
 * `UNLIMITED_STOCK` — not decided yet: a tracking option whose values carry no
 * count at all, so the variant's own stock still rules (today's behaviour).
 * `>= 0` — pieces left for the value this variant stands on.
 */
export function optionAvailability(
  option: OptionTracking | undefined,
  values: ValueTracking[],
): number {
  if (!option || !option.tracksStock) return UNLIMITED_STOCK;

  let smallest = UNLIMITED_STOCK;
  for (const value of values) {
    /* No count on this value means it does not limit the sale — the version's
       own number still does. Only an entered count can make it sell out. */
    if (value.stock === null) continue;
    const units = value.hideStock ? 0 : Math.max(0, value.stock);
    if (units < smallest) smallest = units;
  }
  return smallest;
}

export type StockLevel = "in-stock" | "low-stock" | "out-of-stock";

/**
 * How many of this variant may still be sold.
 *
 * A variant pinned by a value with nothing left is sold out no matter what its
 * own number says — that is the whole point of moving the count onto the
 * colour. Otherwise the variant's own stock rules, and if no option keeps a
 * count at all it falls back to the variant exactly as before.
 *
 * @param variant - The variant's stock, stock visibility and status
 * @param matches - One entry per option this variant fills, in option order
 * @returns {number} Units that may be sold (0 = sold out)
 */
export function availableUnits(
  variant: VariantTracking,
  matches: { option: OptionTracking | undefined; values: ValueTracking[] }[],
): number {
  if (variant.status !== "active" || variant.hideStock) return 0;

  const own = Math.max(0, variant.stock);
  let available = own;
  let decided = false;

  for (const { option, values } of matches) {
    const units = optionAvailability(option, values);
    if (units === UNLIMITED_STOCK) continue;
    decided = true;
    if (units < available) available = units;
  }

  return decided ? available : own;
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

/**
 * The options that decide a sale, in the order they should be shown.
 *
 * Only these get a count box on the product page — the rest are choices.
 */
export function trackingOptions(options: OptionTracking[]): OptionTracking[] {
  return options.filter((option) => option.tracksStock);
}

/**
 * True when nothing on the product can ever say "sold out".
 *
 * Every option is a choice, so the storefront can only ever show a variant as
 * switched off. The manager screens warn instead of leaving it silent.
 */
export function hasNoTrackingOption(options: OptionTracking[]): boolean {
  return options.length > 0 && trackingOptions(options).length === 0;
}
