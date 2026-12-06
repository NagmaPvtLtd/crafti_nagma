import type { Metadata } from "next";

import CollectionBrowse from "../../../(components)/Pages/CollectionBrowse";
import {
  categorySeoDescription,
  categorySeoTitle,
  getCategorySeo,
} from "../../../../utils/Seo/collectionSeo.util";
import {
  buildPageMetadata,
  safeDecodePath,
} from "../../../../utils/Seo/seo.util";

type PageProps = {
  params: Promise<{ locale: string; category: string }>;
};

const FALLBACK_TITLE = "Collections — Handmade Crochet & Embroidery | Crafti Nagma";
const FALLBACK_DESCRIPTION =
  "Browse every handmade shelf at Crafti Nagma — crochet plushies, embroidery hoops, gift sets and custom decor, all made to order.";

export async function generateMetadata({
  params,
}: PageProps): Promise<Metadata> {
  const { locale, category } = await params;
  const slug = safeDecodePath(category);
  const seo = await getCategorySeo(slug);

  return buildPageMetadata({
    locale,
    path: `/collections/${slug}`,
    title: seo ? categorySeoTitle(seo) : FALLBACK_TITLE,
    description: seo ? categorySeoDescription(seo) : FALLBACK_DESCRIPTION,
  });
}

export default async function CollectionCategoryPage({ params }: PageProps) {
  const { category } = await params;

  return <CollectionBrowse category={decodeURIComponent(category)} />;
}
