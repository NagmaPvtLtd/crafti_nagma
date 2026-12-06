import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";

import CategoryList from "../../(components)/Pages/CategoryList";
import { buildPageMetadata } from "../../../utils/Seo/seo.util";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "categoryList" });

  return buildPageMetadata({
    locale,
    path: "/categories",
    title: t("metaTitle"),
    description: t("metaDescription"),
  });
}

export default function CategoriesPage() {
  return <CategoryList />;
}
