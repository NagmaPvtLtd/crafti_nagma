/**
 * The storefront URL of a product - the single place that knows its shape.
 *
 * Used by the catalogue, the product page and the wishlist, so a saved card can
 * never drift from the URL its own card links to.
 */

import type { CollectionCategoryRef } from "../../types/Collection.types";

const ALL_SEGMENT = "all";

export function buildProductHref(
  code: string,
  category: CollectionCategoryRef | null,
  subcategory: CollectionCategoryRef | null,
): string {
  const rootSlug = category?.slug ?? ALL_SEGMENT;
  const subSlug = subcategory?.slug ?? ALL_SEGMENT;
  return `/collections/${rootSlug}/${subSlug}/${encodeURIComponent(code)}`;
}

/** The same URL with one version preselected (`?variant=<sku>`). */
export function buildVariantHref(
  code: string,
  category: CollectionCategoryRef | null,
  subcategory: CollectionCategoryRef | null,
  sku: string,
): string {
  return `${buildProductHref(code, category, subcategory)}?variant=${encodeURIComponent(sku)}`;
}
