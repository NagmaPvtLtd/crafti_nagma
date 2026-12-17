import { z } from "zod";

import { productOptionsSchema } from "./manager.productDetail.zod";

/* ------------------------------------------------------------------ */
/*  Option-impact preview                                              */
/* ------------------------------------------------------------------ */

/**
 * The same option replacement the edit form sends to the PUT endpoint.
 * Removals are what delete variants; additions leave every current variant
 * alone and are only repaired later from the product page's Regenerate.
 */
export const productOptionImpactSchema = z.object({
  options: productOptionsSchema,
});

/* ------------------------------------------------------------------ */
/*  Deletion impact                                                    */
/* ------------------------------------------------------------------ */

export type RetirementAction = "delete" | "disable";

/** One variant inside a product, variant or option-change preview. */
export interface ImpactVariant {
  id: string;
  name: string;
  sku: string;
  status: "active" | "inactive";
  action: RetirementAction;
  ownImages: number;
  linkedImages: number;
  cartItems: number;
  cartUnits: number;
  wishlistSaves: number;
  orderItems: number;
  /** Items whose order is still in flight; they block a hard delete. */
  activeOrderItems: number;
  /** Items on delivered, cancelled, or rejected orders; their snapshot is safe to keep. */
  finishedOrderItems: number;
  reviews: number;
}

/** Rows removed alongside a product delete. */
export interface ImpactCatalog {
  categories: number;
  tags: number;
  features: number;
  careInstructions: number;
  gifts: number;
  personalizations: number;
}

export interface DeletionImpactTotals {
  variantsDeleted: number;
  variantsDisabled: number;
  imagesDeleted: number;
  linkedImages: number;
  cartItems: number;
  cartUnits: number;
  wishlistSaves: number;
  reviews: number;
  reviewPhotos: number;
  orderItemsKept: number;
  activeOrderItems: number;
  finishedOrderItems: number;
}

export interface DeletionImpact {
  /** `recreate` replaces the whole variant set when the option shape changed. */
  scope: "product" | "variant" | "options" | "recreate";
  product: {
    id: string;
    code: string;
    name: string;
    status: "active" | "inactive";
  };
  /** Options/values that the save removes. Empty for a plain delete. */
  removedChoices: { option: string; value: string }[];
  variants: ImpactVariant[];
  reviewPhotos: number;
  catalog: ImpactCatalog | null;
  totals: DeletionImpactTotals;
  /** Variants that lose their last photo because a linked original disappears. */
  autoDisableVariantIds: string[];
  /** A hard delete is refused while a live order still references the rows. */
  blocked: boolean;
  blockedReason: string | null;
}
