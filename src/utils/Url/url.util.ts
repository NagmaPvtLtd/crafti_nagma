/* -------------------------------------------------------------------------- */
/*  Storefront URLs — one place that knows the public product URL shape:      */
/*  /{locale}/collections/{category}/{subcategory}/{base-product}             */
/*  /{locale}/collections/{category}/{subcategory}/{base-product}/{variant}   */
/* -------------------------------------------------------------------------- */

const ALL_SEGMENT = "all";

function segment(value: string | null | undefined): string {
  const clean = (value ?? "").trim();
  return encodeURIComponent(clean || ALL_SEGMENT);
}

export function getCategoryPath(
  categorySlug: string | null | undefined,
): string {
  return `/collections/${segment(categorySlug)}`;
}

export function getSubCategoryPath(
  categorySlug: string | null | undefined,
  subCategorySlug: string | null | undefined,
): string {
  return `/collections/${segment(categorySlug)}/${segment(subCategorySlug)}`;
}

export function getProductPath(
  categorySlug: string | null | undefined,
  subCategorySlug: string | null | undefined,
  productSlug: string,
): string {
  return `${getSubCategoryPath(categorySlug, subCategorySlug)}/${segment(productSlug)}`;
}

export function getVariantPath(
  categorySlug: string | null | undefined,
  subCategorySlug: string | null | undefined,
  productSlug: string,
  variantCode: string,
): string {
  return `${getProductPath(categorySlug, subCategorySlug, productSlug)}/${segment(variantCode)}`;
}
