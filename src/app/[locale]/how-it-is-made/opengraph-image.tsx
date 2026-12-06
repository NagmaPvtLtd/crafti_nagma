import { getTranslations } from "next-intl/server";

import {
  OG_CONTENT_TYPE,
  OG_SIZE,
  renderOG,
} from "../../(components)/utils/ogImage";

export const alt = "How a Crafti Nagma piece is made";
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;

export default async function OGImage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "howItIsMade" });

  return renderOG({
    eyebrow: t("eyebrow"),
    title: t("metaTitle").replace(/ — Crafti Nagma$/, ""),
    subtitle: t("lead"),
  });
}
