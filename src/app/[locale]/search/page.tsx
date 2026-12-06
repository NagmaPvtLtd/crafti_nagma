import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";

import SearchProducts from "../../(components)/Pages/SearchProducts";
import { buildPageMetadata } from "../../../utils/Seo/seo.util";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "search" });

  return buildPageMetadata({
    locale,
    path: "/search",
    title: t("metaTitle"),
    description: t("metaDescription"),
  });
}

export default function SearchPage() {
  return <SearchProducts />;
}
