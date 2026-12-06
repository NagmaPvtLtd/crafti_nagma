import { getTranslations } from "next-intl/server";

import {
  OG_CONTENT_TYPE,
  OG_SIZE,
  renderOG,
} from "../../(components)/utils/ogImage";

export const alt = "Crafti Nagma handmade collections";
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;

export default async function OGImage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "collections" });

  return renderOG({
    eyebrow: "Crafti Nagma",
    title: t("ourCollection"),
    subtitle: t("metaDescription"),
  });
}
