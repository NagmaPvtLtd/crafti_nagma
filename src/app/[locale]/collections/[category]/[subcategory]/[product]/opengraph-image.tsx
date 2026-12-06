import {
  OG_CONTENT_TYPE,
  OG_SIZE,
  loadImageDataUrl,
  renderOG,
} from "../../../../../(components)/utils/ogImage";
import { getProductSeo } from "../../../../../../utils/Seo/collectionSeo.util";
import { safeDecodePath } from "../../../../../../utils/Seo/seo.util";

export const alt = "Crafti Nagma handmade product";
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;

export default async function OGImage({
  params,
}: {
  params: Promise<{
    locale: string;
    category: string;
    subcategory: string;
    product: string;
  }>;
}) {
  const { product } = await params;
  const seo = await getProductSeo(safeDecodePath(product));

  /* A manager sometimes repeats the product name in the short description;
     the card should not print the same sentence twice. */
  const brief = seo?.briefDescription?.trim() ?? "";

  return renderOG({
    eyebrow: seo?.categoryName ?? "Crafti Nagma",
    title: seo?.name ?? "Handmade by Crafti Nagma",
    subtitle:
      brief && brief !== seo?.name.trim()
        ? brief
        : "Handmade to order — crocheted or embroidered by hand, shipped across India.",
    /* The first photo of the version the page opens on. */
    imageUrl: await loadImageDataUrl(seo?.imageUrl),
  });
}
