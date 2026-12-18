import type { Metadata } from "next";
import { notFound } from "next/navigation";

import CollectionProduct from "../../../../../(components)/Pages/CollectionProduct";
import {
  productSeoDescription,
  productSeoTitle,
} from "../../../../../../utils/Seo/collectionSeo.util";
import {
  buildPageMetadata,
  safeDecodePath,
} from "../../../../../../utils/Seo/seo.util";
import { loadProductDetail } from "../../../../../../utils/Product/productDetail.util";

type PageProps = {
  params: Promise<{
    locale: string;
    category: string;
    subcategory: string;
    product: string;
  }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
};

export async function generateMetadata({
  params,
  searchParams,
}: PageProps): Promise<Metadata> {
  const { locale, category, subcategory, product } = await params;
  const query = await searchParams;

  const code = safeDecodePath(product);
  const variant = typeof query.variant === "string" ? query.variant : "";
  const loaded = await loadProductDetail(code, variant);
  if (!loaded) notFound();

  return buildPageMetadata({
    locale,
    path: `/collections/${safeDecodePath(category)}/${safeDecodePath(
      subcategory,
    )}/${code}`,
    title: productSeoTitle(loaded.seo),
    description: productSeoDescription(loaded.seo),
  });
}

export default async function CollectionProductPage({
  params,
  searchParams,
}: PageProps) {
  const { product } = await params;
  const query = await searchParams;

  const code = safeDecodePath(product);
  const variant = typeof query.variant === "string" ? query.variant : "";
  const loaded = await loadProductDetail(code, variant);
  if (!loaded) notFound();

  return (
    <CollectionProduct
      key={code}
      code={code}
      initialData={loaded.response}
    />
  );
}
