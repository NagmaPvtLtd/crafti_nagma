import {
  OG_CONTENT_TYPE,
  OG_SIZE,
  renderOG,
} from "../(components)/utils/ogImage";

export const alt = "Crafti Nagma — Handmade Crochet & Embroidery";
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;

export default function OGImage() {
  return renderOG({
    eyebrow: "Handmade in India",
    title: "Crafti Nagma",
    subtitle:
      "Crochet gifts, embroidery hoops and custom decor, stitched by hand and made to order.",
  });
}
