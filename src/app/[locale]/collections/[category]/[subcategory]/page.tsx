import type { Metadata } from "next";

import CollectionBrowse from "../../../../(components)/Pages/CollectionBrowse";
import {
  categorySeoDescription,
  categorySeoTitle,
  getSubcategorySeo,
} from "../../../../../utils/Seo/collectionSeo.util";
import {
  buildPageMetadata,
  safeDecodePath,
} from "../../../../../utils/Seo/seo.util";

type PageProps = {
  params: Promise<{ locale: string; category: string; subcategory: string }>;
};

const FALLBACK_TITLE = "Collections — Handmade Crochet & Embroidery | Crafti Nagma";
const FALLBACK_DESCRIPTION =
  "Browse every handmade shelf at Crafti Nagma — crochet plushies, embroidery hoops, gift sets and custom decor, all made to order.";

export async function generateMetadata({
  params,
}: PageProps): Promise<Metadata> {
  const { locale, category, subcategory } = await params;
  const categorySlug = safeDecodePath(category);
  const subcategorySlug = safeDecodePath(subcategory);
  const seo = await getSubcategorySeo(categorySlug, subcategorySlug);

  return buildPageMetadata({
    locale,
    path: `/collections/${categorySlug}/${subcategorySlug}`,
    title: seo ? categorySeoTitle(seo) : FALLBACK_TITLE,
    description: seo ? categorySeoDescription(seo) : FALLBACK_DESCRIPTION,
  });
}

export default async function CollectionSubcategoryPage({
  params,
}: PageProps) {
  const { category, subcategory } = await params;

  return (
    <CollectionBrowse
      category={decodeURIComponent(category)}
      subcategory={decodeURIComponent(subcategory)}
    />
  );
}
