import {
  OG_CONTENT_TYPE,
  OG_SIZE,
  renderOG,
} from "../../../(components)/utils/ogImage";

export const alt = "Crafti Nagma cancellation and refund policy";
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;

export default function OGImage() {
  return renderOG({
    eyebrow: "Crafti Nagma",
    title: "Cancellation & Refund",
    subtitle: "How cancellations and refunds work for handmade orders.",
  });
}
