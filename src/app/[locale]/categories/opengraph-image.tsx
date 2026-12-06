import { getTranslations } from "next-intl/server";

import {
  OG_CONTENT_TYPE,
  OG_SIZE,
  renderOG,
} from "../../(components)/utils/ogImage";

export const alt = "Browse Crafti Nagma by category";
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;

export default async function OGImage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "categoryList" });

  return renderOG({
    eyebrow: "Crafti Nagma",
    title: t("browseByCategory"),
    subtitle: t("metaDescription"),
  });
}
