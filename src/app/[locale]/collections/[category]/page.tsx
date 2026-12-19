import type { Metadata } from "next";

import CollectionBrowse from "../../../(components)/Pages/CollectionBrowse";
import JsonLd from "../../../(components)/utils/JsonLd";
import {
  categorySeoDescription,
  categorySeoTitle,
  getCategorySeo,
} from "../../../../utils/Seo/collectionSeo.util";
import { categoryBreadcrumbJsonLd } from "../../../../utils/Seo/jsonLd.util";
import {
  buildPageMetadata,
  safeDecodePath,
} from "../../../../utils/Seo/seo.util";
import { loadCollectionsCatalogue } from "../../../../utils/Product/collectionsCatalogue.util";
import { getCategoryPath } from "../../../../utils/Url/url.util";
import type { CollectionsResponse } from "../../../../types/Collection.types";

export const dynamic = "force-dynamic";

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
    path: getCategoryPath(slug),
    title: seo ? categorySeoTitle(seo) : FALLBACK_TITLE,
    description: seo ? categorySeoDescription(seo) : FALLBACK_DESCRIPTION,
  });
}

export default async function CollectionCategoryPage({ params }: PageProps) {
  const { locale, category } = await params;
  const slug = safeDecodePath(category);

  let initialData: CollectionsResponse | null = null;
  try {
    initialData = await loadCollectionsCatalogue({ category: slug });
  } catch (err) {
    console.error("[COLLECTION CATEGORY PAGE]", err);
  }

  const seo = initialData?.scope?.found ? await getCategorySeo(slug) : null;

  return (
    <>
      {seo && (
        <JsonLd
          data={categoryBreadcrumbJsonLd({
            locale,
            category: { id: seo.slug, name: seo.name, slug: seo.slug },
          })}
        />
      )}
      <CollectionBrowse category={slug} initialData={initialData} />
    </>
  );
}
