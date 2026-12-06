import {
  OG_CONTENT_TYPE,
  OG_SIZE,
  loadImageDataUrl,
  renderOG,
} from "../../../../(components)/utils/ogImage";
import { getSubcategorySeo } from "../../../../../utils/Seo/collectionSeo.util";
import { safeDecodePath } from "../../../../../utils/Seo/seo.util";

export const alt = "Crafti Nagma collection";
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;

export default async function OGImage({
  params,
}: {
  params: Promise<{ locale: string; category: string; subcategory: string }>;
}) {
  const { category, subcategory } = await params;
  const seo = await getSubcategorySeo(
    safeDecodePath(category),
    safeDecodePath(subcategory),
  );

  const subtitle = seo
    ? seo.productCount > 0
      ? `${seo.productCount} handmade ${
          seo.productCount === 1 ? "piece" : "pieces"
        } in ${seo.name} — made to order and shipped across India.`
      : `Handmade ${seo.name}, made to order and shipped across India.`
    : "Handmade crochet and embroidery by Crafti Nagma.";

  return renderOG({
    eyebrow: seo?.parentName ?? "Collection",
    title: seo?.name ?? "Handmade collections",
    subtitle,
    imageUrl: await loadImageDataUrl(seo?.imageUrl),
  });
}
