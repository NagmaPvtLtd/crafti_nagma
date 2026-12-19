import type { Metadata } from "next";

import CollectionProduct from "../../../../../../(components)/Pages/CollectionProduct";
import JsonLd from "../../../../../../(components)/utils/JsonLd";
import {
  productBreadcrumbJsonLd,
  productJsonLd,
} from "../../../../../../../utils/Seo/jsonLd.util";
import {
  productPageMetadata,
  resolveProductRoute,
} from "../../../../../../../utils/Product/productRoute.util";

type PageProps = {
  params: Promise<{
    locale: string;
    category: string;
    subcategory: string;
    baseSlug: string;
    variantCode: string;
  }>;
};

export async function generateMetadata({
  params,
}: PageProps): Promise<Metadata> {
  const route = await params;
  const resolved = await resolveProductRoute(route);
  return productPageMetadata(route.locale, resolved);
}

export default async function CollectionVariantPage({ params }: PageProps) {
  const route = await params;
  const { loaded, pagePath, isVariantPage } = await resolveProductRoute(route);
  const { product, variant, variants } = loaded.response;

  return (
    <>
      <JsonLd
        data={[
          productJsonLd({
            locale: route.locale,
            product,
            variant,
            variants,
            pagePath,
            isVariantPage,
          }),
          productBreadcrumbJsonLd({
            locale: route.locale,
            product,
            variant,
            isVariantPage,
          }),
        ]}
      />
      <CollectionProduct
        key={`${product.code}|${variant?.sku ?? ""}`}
        code={product.code}
        initialData={loaded.response}
      />
    </>
  );
}
