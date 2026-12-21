/**
 * Cart.types.ts
 *
 * Shapes shared by `/api/user/cart` and the cart UI.
 */

import type { PersonalizationData } from "./Order/Order.types";

export type CartItemView = {
  variantId: string;
  sku: string;
  productName: string;
  productCode: string;
  /** Display name — the variant's own name, falling back to the product's. */
  name: string;
  /** Clean storefront URL of the product (no `?variant=`). */
  href: string;
  imageUrl: string | null;
  price: number;
  compareAtPrice: number | null;
  /** This variant's own delivery charge; the order takes the highest in the cart. */
  deliveryCharges: number;
  quantity: number;
  lineTotal: number;
  /** Shopper's saved personalization for this line, or `null` when none. */
  personalizationData: PersonalizationData | null;
  stock: number;
  /** Smallest order the variant allows (null = 1). */
  minOrderQty: number | null;
  /** Largest order the variant allows (null = no limit). */
  maxOrderQty: number | null;
  status: "active" | "inactive";
  /**
   * `status === "active" && stock > 0` and the manager has not hidden the
   * stock — only these count towards the totals.
   */
  available: boolean;
};

export type CartSummary = {
  /** Available lines, not the sum of quantities. */
  itemCount: number;
  quantity: number;
  subtotal: number;
};

export type CartResponse = {
  ok: true;
  items: CartItemView[];
  summary: CartSummary;
};
