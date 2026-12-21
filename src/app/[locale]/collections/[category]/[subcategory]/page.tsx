import type { Metadata } from "next";

import CollectionBrowse from "../../../../(components)/Pages/CollectionBrowse";
import JsonLd from "../../../../(components)/utils/JsonLd";
import {
  categorySeoDescription,
  categorySeoTitle,
  getSubcategorySeo,
} from "../../../../../utils/Seo/collectionSeo.util";
import { categoryBreadcrumbJsonLd } from "../../../../../utils/Seo/jsonLd.util";
import {
  buildPageMetadata,
  safeDecodePath,
} from "../../../../../utils/Seo/seo.util";
import { loadCollectionsCatalogue } from "../../../../../utils/Product/collectionsCatalogue.util";
import { getSubCategoryPath } from "../../../../../utils/Url/url.util";
import type { CollectionsResponse } from "../../../../../types/Collection.types";

export const dynamic = "force-dynamic";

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
    path: getSubCategoryPath(categorySlug, subcategorySlug),
    title: seo ? categorySeoTitle(seo) : FALLBACK_TITLE,
    description: seo ? categorySeoDescription(seo) : FALLBACK_DESCRIPTION,
  });
}

export default async function CollectionSubcategoryPage({
  params,
}: PageProps) {
  const { locale, category, subcategory } = await params;
  const categorySlug = safeDecodePath(category);
  const subcategorySlug = safeDecodePath(subcategory);

  let initialData: CollectionsResponse | null = null;
  try {
    initialData = await loadCollectionsCatalogue({
      category: categorySlug,
      subcategory: subcategorySlug,
    });
  } catch (err) {
    console.error("[COLLECTION SUBCATEGORY PAGE]", err);
  }

  const seo = initialData?.scope?.found
    ? await getSubcategorySeo(categorySlug, subcategorySlug)
    : null;

  return (
    <>
      {seo && (
        <JsonLd
          data={categoryBreadcrumbJsonLd({
            locale,
            category: {
              id: seo.parentSlug ?? "",
              name: seo.parentName ?? "",
              slug: seo.parentSlug ?? categorySlug,
            },
            subcategory: { id: seo.slug, name: seo.name, slug: seo.slug },
          })}
        />
      )}
      <CollectionBrowse
        category={categorySlug}
        subcategory={subcategorySlug}
        initialData={initialData}
      />
    </>
  );
}
