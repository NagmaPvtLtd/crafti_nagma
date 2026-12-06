import type { Metadata } from "next";

import CollectionProduct from "../../../../../(components)/Pages/CollectionProduct";
import {
  getProductSeo,
  productSeoDescription,
  productSeoTitle,
} from "../../../../../../utils/Seo/collectionSeo.util";
import {
  buildPageMetadata,
  safeDecodePath,
} from "../../../../../../utils/Seo/seo.util";

type PageProps = {
  params: Promise<{
    locale: string;
    category: string;
    subcategory: string;
    product: string;
  }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
};

const FALLBACK_TITLE = "Handmade product — Crafti Nagma";
const FALLBACK_DESCRIPTION =
  "A handmade piece by Crafti Nagma — crocheted or embroidered to order and shipped across India.";

export async function generateMetadata({
  params,
  searchParams,
}: PageProps): Promise<Metadata> {
  const { locale, category, subcategory, product } = await params;
  const query = await searchParams;

  const code = safeDecodePath(product);
  const variant = typeof query.variant === "string" ? query.variant : null;
  const seo = await getProductSeo(code, variant);

  return buildPageMetadata({
    locale,
    path: `/collections/${safeDecodePath(category)}/${safeDecodePath(
      subcategory,
    )}/${code}`,
    title: seo ? productSeoTitle(seo) : FALLBACK_TITLE,
    description: seo ? productSeoDescription(seo) : FALLBACK_DESCRIPTION,
  });
}

export default async function CollectionProductPage({ params }: PageProps) {
  const { product } = await params;

  return <CollectionProduct code={decodeURIComponent(product)} />;
}
