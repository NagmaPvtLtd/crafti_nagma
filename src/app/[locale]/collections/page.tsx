import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";

import Collections from "../../(components)/Pages/Collections";
import { buildPageMetadata } from "../../../utils/Seo/seo.util";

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

export default function CollectionsPage() {
  return <Collections />;
}
