import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";

import Collections from "../../(components)/Pages/Collections";
import { buildPageMetadata } from "../../../utils/Seo/seo.util";
import { loadCollectionsCatalogue } from "../../../utils/Product/collectionsCatalogue.util";
import type { CollectionsResponse } from "../../../types/Collection.types";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "collections" });

  return buildPageMetadata({
    locale,
    path: "/collections",
    title: t("metaTitle"),
    description: t("metaDescription"),
  });
}

export default async function CollectionsPage() {
  let initialData: CollectionsResponse | null = null;
  try {
    initialData = await loadCollectionsCatalogue();
  } catch (err) {
    console.error("[COLLECTIONS PAGE]", err);
  }

  return <Collections initialData={initialData} />;
}
