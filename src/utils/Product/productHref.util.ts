/**
 * The storefront URL of a product (base product page) or one of its variants.
 *
 * The base product page is the main ranking page. A variant is its child, and
 * every URL is built by the shared helpers in `utils/Url/url.util.ts`.
 */

import type { CollectionCategoryRef } from "../../types/Collection.types";
import { getProductPath, getVariantPath } from "../Url/url.util";

export function buildProductHref(
  productSlug: string,
  category: CollectionCategoryRef | null,
  subcategory: CollectionCategoryRef | null,
  variantCode?: string | null,
): string {
  const rootSlug = category?.slug ?? "all";
  const subSlug = subcategory?.slug ?? "all";
  if (variantCode) {
    return getVariantPath(rootSlug, subSlug, productSlug, variantCode);
  }
  return getProductPath(rootSlug, subSlug, productSlug);
}
