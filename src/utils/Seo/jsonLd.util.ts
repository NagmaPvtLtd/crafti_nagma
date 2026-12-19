import { SITE_NAME, SITE_URL, localePath } from "./seo.util";
import {
  getCategoryPath,
  getProductPath,
  getSubCategoryPath,
  getVariantPath,
} from "../Url/url.util";
import type {
  CollectionCategoryRef,
  CollectionProductDetail,
  CollectionVariant,
  CollectionVariantRef,
} from "../../types/Collection.types";

export type JsonLdObject = Record<string, unknown>;

export type BreadcrumbItem = {
  name: string;
  path: string;
};

function absolute(locale: string, path: string): string {
  return `${SITE_URL}${localePath(locale, path)}`;
}

export function breadcrumbListJsonLd(
  locale: string,
  items: BreadcrumbItem[],
): JsonLdObject {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: item.name,
      item: absolute(locale, item.path),
    })),
  };
}

function cleanText(
  ...values: (string | null | undefined)[]
): string | undefined {
  for (const value of values) {
    const text = value?.trim();
    if (text) return text;
  }
  return undefined;
}

function imagesOf(
  product: CollectionProductDetail,
  variant: CollectionVariant | null,
): string[] {
  const images =
    variant && variant.images.length > 0 ? variant.images : product.images;
  return images.map((image) => image.url);
}

function offerJsonLd(input: {
  url: string;
  price: number;
  inStock: boolean;
  deliveryCharges: number;
  processingTime: string | null;
}): JsonLdObject {
  return {
    "@type": "Offer",
    url: input.url,
    priceCurrency: "INR",
    price: input.price,
    availability: input.inStock
      ? "https://schema.org/InStock"
      : "https://schema.org/OutOfStock",
    itemCondition: "https://schema.org/NewCondition",
    seller: { "@type": "Organization", name: SITE_NAME, url: SITE_URL },
    shippingDetails: {
      "@type": "OfferShippingDetails",
      shippingDestination: { "@type": "DefinedRegion", addressCountry: "IN" },
      shippingRate: {
        "@type": "MonetaryAmount",
        value: input.deliveryCharges,
        currency: "INR",
      },
      deliveryTime: {
        "@type": "ShippingDeliveryTime",
        handlingTime: {
          "@type": "QuantitativeValue",
          description: input.processingTime ?? "Made to order",
        },
      },
    },
  };
}

function categoryPath(
  category: CollectionCategoryRef | null,
  subcategory: CollectionCategoryRef | null,
): [string, string] {
  return [category?.slug ?? "all", subcategory?.slug ?? "all"];
}

export function productJsonLd(input: {
  locale: string;
  product: CollectionProductDetail;
  variant: CollectionVariant | null;
  variants: CollectionVariantRef[];
  pagePath: string;
  isVariantPage: boolean;
}): JsonLdObject {
  const { locale, product, variant, variants, pagePath, isVariantPage } = input;
  const [categorySlug, subcategorySlug] = categoryPath(
    product.category,
    product.subcategory,
  );
  const basePath = getProductPath(categorySlug, subcategorySlug, product.slug);
  const baseUrl = absolute(locale, basePath);
  const pageUrl = absolute(locale, pagePath);
  const productDescription = cleanText(
    product.briefDescription,
    product.description,
  );
  const brand = { "@type": "Brand", name: SITE_NAME };

  if (isVariantPage && variant) {
    return {
      "@context": "https://schema.org",
      "@type": "Product",
      name: cleanText(variant.name, product.name) ?? product.name,
      sku: variant.sku,
      description: cleanText(
        variant.briefDescription,
        variant.description,
        product.briefDescription,
        product.description,
      ),
      image: imagesOf(product, variant),
      brand,
      url: pageUrl,
      isVariantOf: {
        "@type": "ProductGroup",
        productGroupID: product.code,
        name: product.name,
        url: baseUrl,
      },
      offers: offerJsonLd({
        url: pageUrl,
        price: variant.price,
        inStock: variant.status === "active" && variant.stock > 0,
        deliveryCharges: variant.deliveryCharges,
        processingTime: variant.processingTime ?? product.processingTime,
      }),
    };
  }

  const displayOffer = variant
    ? offerJsonLd({
        url: baseUrl,
        price: variant.price,
        inStock: variant.status === "active" && variant.stock > 0,
        deliveryCharges: variant.deliveryCharges,
        processingTime: variant.processingTime ?? product.processingTime,
      })
    : undefined;

  if (variants.length > 1) {
    return {
      "@context": "https://schema.org",
      "@type": "ProductGroup",
      productGroupID: product.code,
      name: product.name,
      description: productDescription,
      image: imagesOf(product, variant),
      brand,
      url: baseUrl,
      ...(displayOffer ? { offers: displayOffer } : {}),
      hasVariant: variants
        .filter((item) => item.status === "active")
        .map((item) => {
          const variantPath = getVariantPath(
            categorySlug,
            subcategorySlug,
            product.slug,
            item.sku,
          );
          const variantUrl = absolute(locale, variantPath);
          return {
            "@type": "Product",
            name: product.name,
            sku: item.sku,
            url: variantUrl,
            brand,
            offers: offerJsonLd({
              url: variantUrl,
              price: item.price,
              inStock: item.available > 0,
              deliveryCharges: product.deliveryCharges,
              processingTime: product.processingTime,
            }),
          };
        }),
    };
  }

  return {
    "@context": "https://schema.org",
    "@type": "Product",
    name: product.name,
    sku: variant?.sku ?? product.code,
    description: productDescription,
    image: imagesOf(product, variant),
    brand,
    url: pageUrl,
    ...(displayOffer ? { offers: displayOffer } : {}),
  };
}

export function categoryBreadcrumbJsonLd(input: {
  locale: string;
  category: CollectionCategoryRef | null;
  subcategory?: CollectionCategoryRef | null;
}): JsonLdObject {
  const { locale, category, subcategory } = input;
  const items: BreadcrumbItem[] = [
    { name: "Home", path: "/" },
    { name: "Collections", path: "/collections" },
  ];
  if (category) {
    items.push({
      name: category.name,
      path: getCategoryPath(category.slug),
    });
  }
  if (category && subcategory) {
    items.push({
      name: subcategory.name,
      path: getSubCategoryPath(category.slug, subcategory.slug),
    });
  }
  return breadcrumbListJsonLd(locale, items);
}

export function productBreadcrumbJsonLd(input: {
  locale: string;
  product: CollectionProductDetail;
  variant: CollectionVariant | null;
  isVariantPage: boolean;
}): JsonLdObject {
  const { locale, product, variant, isVariantPage } = input;
  const [categorySlug, subcategorySlug] = categoryPath(
    product.category,
    product.subcategory,
  );
  const basePath = getProductPath(categorySlug, subcategorySlug, product.slug);
  const items: BreadcrumbItem[] = [
    { name: "Home", path: "/" },
    { name: "Collections", path: "/collections" },
  ];
  if (product.category) {
    items.push({
      name: product.category.name,
      path: getCategoryPath(product.category.slug),
    });
  }
  if (product.subcategory) {
    items.push({
      name: product.subcategory.name,
      path: getSubCategoryPath(categorySlug, subcategorySlug),
    });
  }
  if (isVariantPage && variant) {
    items.push({ name: product.name, path: basePath });
    items.push({
      name: cleanText(variant.name, variant.sku) ?? variant.sku,
      path: getVariantPath(
        categorySlug,
        subcategorySlug,
        product.slug,
        variant.sku,
      ),
    });
  } else {
    items.push({ name: product.name, path: basePath });
  }
  return breadcrumbListJsonLd(locale, items);
}
