import {
  OG_CONTENT_TYPE,
  OG_SIZE,
  renderOG,
} from "../../../(components)/utils/ogImage";

export const alt = "Crafti Nagma terms of service";
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;

export default function OGImage() {
  return renderOG({
    eyebrow: "Crafti Nagma",
    title: "Terms of Service",
    subtitle: "The terms that govern your use of the Crafti Nagma website.",
  });
}
