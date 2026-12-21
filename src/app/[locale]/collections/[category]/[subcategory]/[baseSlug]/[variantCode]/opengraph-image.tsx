import {
  OG_CONTENT_TYPE,
  OG_SIZE,
  loadImageDataUrl,
  renderOG,
} from "../../../../../../(components)/utils/ogImage";
import { loadProductDetail } from "../../../../../../../utils/Product/productDetail.util";
import { safeDecodePath } from "../../../../../../../utils/Seo/seo.util";

export const alt = "Crafti Nagma handmade product variant";
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;

export default async function OGImage({
  params,
}: {
  params: Promise<{
    locale: string;
    category: string;
    subcategory: string;
    baseSlug: string;
    variantCode: string;
  }>;
}) {
  const { baseSlug, variantCode } = await params;
  const loaded = await loadProductDetail(
    safeDecodePath(baseSlug),
    safeDecodePath(variantCode),
  );
  const product = loaded?.response.product ?? null;
  const variant = loaded?.response.variant ?? null;
  const brief =
    variant?.briefDescription?.trim() ||
    product?.briefDescription?.trim() ||
    "";
  const title =
    variant?.name?.trim() ||
    product?.name ||
    "Handmade by Crafti Nagma";
  const name = product?.name?.trim() ?? "";
  const imageUrl =
    variant?.images[0]?.url ?? product?.images[0]?.url ?? null;

  return renderOG({
    eyebrow: product?.category?.name ?? "Crafti Nagma",
    title,
    subtitle:
      brief && brief !== name
        ? brief
        : "Handmade to order — crocheted or embroidered by hand, shipped across India.",
    imageUrl: await loadImageDataUrl(imageUrl),
  });
}
