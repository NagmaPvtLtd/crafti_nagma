import type { MetadataRoute } from "next";

import { PWA_BACKGROUND_COLOR, PWA_THEME_COLOR } from "../utils/pwa.util";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Crafti Nagma — Handmade Crochet & Embroidery",
    short_name: "Crafti Nagma",
    description:
      "Shop handmade crochet gifts, embroidery hoops, and custom decor. Made with love by Crafti Nagma",
    lang: "en",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: PWA_BACKGROUND_COLOR,
    theme_color: PWA_THEME_COLOR,
    icons: [
      {
        src: "/icons/icon-192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icons/icon-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icons/icon-maskable-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
