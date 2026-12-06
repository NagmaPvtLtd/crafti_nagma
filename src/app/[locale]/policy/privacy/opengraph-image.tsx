import {
  OG_CONTENT_TYPE,
  OG_SIZE,
  renderOG,
} from "../../../(components)/utils/ogImage";

export const alt = "Crafti Nagma privacy policy";
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;

export default function OGImage() {
  return renderOG({
    eyebrow: "Crafti Nagma",
    title: "Privacy Policy",
    subtitle:
      "How your personal information is collected, used, stored and protected.",
  });
}
