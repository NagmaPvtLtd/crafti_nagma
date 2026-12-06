import type { MetadataRoute } from "next";

import { SITE_URL } from "../utils/Seo/seo.util";

/* -------------------------------------------------------------------------- */
/*  /robots.txt — crawlers may read the storefront, never the staff or the     */
/*  signed-in areas.                                                          */
/* -------------------------------------------------------------------------- */

/**
 * @brief Describes the crawl rules and points crawlers at `/sitemap.xml`.
 * @returns {MetadataRoute.Robots} The robots.txt rules
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: ["/", "/contact"],
        disallow: [
          "/admin",
          "/admin/",
          "/manager",
          "/manager/",
          "/dashboard",
          "/dashboard/",
          "/cart",
          "/login",
          "/offline",
          "/api/",
        ],
      },
    ],
    sitemap: `${SITE_URL}/sitemap.xml`,
    host: SITE_URL,
  };
}
