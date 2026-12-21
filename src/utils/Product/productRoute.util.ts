import type { Metadata } from "next";
import { notFound, permanentRedirect } from "next/navigation";

import { loadProductDetail } from "./productDetail.util";
import {
  SITE_NAME,
  buildPageMetadata,
  localePath,
  safeDecodePath,
} from "../Seo/seo.util";
import {
  plainText,
  productSeoDescription,
  productSeoTitle,
} from "../Seo/collectionSeo.util";
import { getProductPath, getVariantPath } from "../Url/url.util";

export type ProductRouteParams = {
  locale: string;
  category: string;
  subcategory: string;
  baseSlug: string;
  variantCode?: string;
};

export async function resolveProductRoute(params: ProductRouteParams) {
  const { locale } = params;
  const categorySlugIn = safeDecodePath(params.category);
  const subcategorySlugIn = safeDecodePath(params.subcategory);
  const baseIn = safeDecodePath(params.baseSlug);
  const variantIn = params.variantCode
    ? safeDecodePath(params.variantCode)
    : "";

  const loaded = await loadProductDetail(baseIn, variantIn);
  if (!loaded) notFound();

  const { product, variant, variants } = loaded.response;

  if (variantIn) {
    const match = variants.find(
      (item) => item.sku === variantIn && item.status === "active",
    );
    if (!match || !variant || variant.sku !== variantIn) notFound();
  }

  const categorySlug = product.category?.slug ?? "all";
  const subcategorySlug = product.subcategory?.slug ?? "all";
  const basePath = getProductPath(categorySlug, subcategorySlug, product.slug);

  const legacyVariant = !variantIn
    ? variants.find(
        (item) => item.sku === baseIn && item.status === "active",
      )
    : undefined;

  const pagePath = legacyVariant
    ? getVariantPath(
        categorySlug,
        subcategorySlug,
        product.slug,
        legacyVariant.sku,
      )
    : variantIn
      ? getVariantPath(
          categorySlug,
          subcategorySlug,
          product.slug,
          variant?.sku ?? variantIn,
        )
      : basePath;

  const incomingPath = variantIn
    ? getVariantPath(categorySlugIn, subcategorySlugIn, baseIn, variantIn)
    : getProductPath(categorySlugIn, subcategorySlugIn, baseIn);

  if (incomingPath !== pagePath) {
    permanentRedirect(localePath(locale, pagePath));
  }

  const isVariantPage = Boolean(variantIn || legacyVariant);
  const canonicalPath = pagePath;

  return {
    loaded,
    pagePath,
    canonicalPath,
    basePath,
    isVariantPage,
    categorySlug,
    subcategorySlug,
  };
}

export function productPageMetadata(
  locale: string,
  resolved: Awaited<ReturnType<typeof resolveProductRoute>>,
): Metadata {
  const { loaded, canonicalPath, isVariantPage } = resolved;
  const { product, variant } = loaded.response;
  const title = isVariantPage && variant?.name?.trim()
    ? `${variant.name.trim()} — ${product.name} | ${SITE_NAME}`
    : productSeoTitle(loaded.seo);
  const variantSource =
    isVariantPage && variant
      ? variant.briefDescription?.trim() || variant.description?.trim()
      : "";
  const description = variantSource
    ? plainText(variantSource, 200)
    : productSeoDescription(loaded.seo);

  const metadata = buildPageMetadata({
    locale,
    path: canonicalPath,
    title,
    description,
  });

  return {
    ...metadata,
    robots: { index: true, follow: true },
  };
}
