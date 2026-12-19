import { localePath } from "../Seo/seo.util";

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

export function getCategoryUrl(
  locale: string,
  categorySlug: string | null | undefined,
): string {
  return localePath(locale, getCategoryPath(categorySlug));
}

export function getSubCategoryUrl(
  locale: string,
  categorySlug: string | null | undefined,
  subCategorySlug: string | null | undefined,
): string {
  return localePath(locale, getSubCategoryPath(categorySlug, subCategorySlug));
}

export function getProductUrl(
  locale: string,
  categorySlug: string | null | undefined,
  subCategorySlug: string | null | undefined,
  productSlug: string,
): string {
  return localePath(
    locale,
    getProductPath(categorySlug, subCategorySlug, productSlug),
  );
}

export function getVariantUrl(
  locale: string,
  categorySlug: string | null | undefined,
  subCategorySlug: string | null | undefined,
  productSlug: string,
  variantCode: string,
): string {
  return localePath(
    locale,
    getVariantPath(categorySlug, subCategorySlug, productSlug, variantCode),
  );
}
