/**
 * Wishlist.types.ts
 *
 * Shapes shared by `/api/user/wishlist/*` and every wishlist surface.
 *
 * A wishlist row is a VARIANT, never a product: two versions of the same piece
 * are two rows, two ids and two separate cards.
 */

/**
 * Derived at read time, never stored:
 *   inactive    - the product itself was switched off
 *   unavailable - the variant was switched off
 *   out_of_stock - active, but sold out or its stock is hidden
 */
export type WishlistAvailability =
  | "available"
  | "inactive"
  | "unavailable"
  | "out_of_stock";

export type WishlistItemView = {
  variantId: string;
  productId: string;
  productCode: string;
  productName: string;
  productSlug: string;
  /** The variant's own name, when the studio gave it one. */
  variantName: string | null;
  /** `Red / M` - the variant's option values, in studio order. Empty when none. */
  optionLabel: string;
  sku: string;
  imageUrl: string | null;
  price: number;
  compareAtPrice: number | null;
  stock: number;
  /** Product page with this exact version preselected. */
  href: string;
  availability: WishlistAvailability;
  /** Shopper-facing reason for the notice, null when available. */
  unavailableReason: string | null;
  /**
   * How many of this version already sit in the shopper's cart, so a card can
   * say "in your cart" instead of offering a move that would look like a no-op.
   * Never a second caused by the move itself: the wishlist row is untouched.
   */
  inCartQuantity: number;
  /**
   * Audit stamp, rewritten on EVERY move to the cart. It says "last moved", not
   * "moved once", so shopping for the same piece twice keeps the history honest.
   */
  movedToCartAt: string | null;
  addedAt: string;
};

export type WishlistSummary = {
  /** Every saved row, available or not. */
  itemCount: number;
  availableCount: number;
  unavailableCount: number;
};

export type WishlistResponse = {
  ok: true;
  items: WishlistItemView[];
  summary: WishlistSummary;
  /** Saved variant ids, so a caller never has to derive them from `items`. */
  variantIds: string[];
};

export type WishlistIdsResponse = {
  ok: true;
  variantIds: string[];
};

/**
 * Machine-readable failure codes. The client branches on these, never on the
 * message, because the message is what the shopper reads.
 */
export type WishlistErrorCode =
  | "VALIDATION"
  | "VARIANT_NOT_FOUND"
  | "PRODUCT_UNAVAILABLE"
  | "OUT_OF_STOCK"
  | "ALREADY_SAVED"
  | "NOT_SAVED"
  | "WISHLIST_FULL"
  | "CART_UNAVAILABLE"
  | "INTERNAL";
