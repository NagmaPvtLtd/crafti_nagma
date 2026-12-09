import type { MetadataRoute } from "next";

import { SITE_URL } from "../utils/Seo/seo.util";
import { routing } from "../i18n/routing";

/* -------------------------------------------------------------------------- */
/*  /robots.txt — crawlers may read the storefront, never the staff or the     */
/*  signed-in areas.                                                          */
/* -------------------------------------------------------------------------- */

/**
 * Areas no crawler may enter: staff panels, the signed-in dashboard, the cart,
 * the sign-in form, the offline shell and every API route. Boilerplate route
 * directives (`/_next`, `/favicon.ico` and friends) are not listed — Google
 * ignores robots.txt for those anyway.
 */
const PRIVATE_AREAS = [
  "/admin",
  "/manager",
  "/dashboard",
  "/cart",
  "/login",
  "/offline",
  "/api",
] as const;

/**
 * Every locale the site is served in: English without a prefix, then `/hi`
 * and any language added to `routing.locales` later. Derived, never typed out,
 * so a new language cannot leave its private pages crawlable.
 */
function localePrefixes(): string[] {
  return routing.locales.map((locale) =>
    locale === routing.defaultLocale ? "" : `/${locale}`,
  );
}

/**
 * Both forms of each private area: the bare path and the path plus `/`.
 * `Disallow: /admin` already covers the directory in the robots standard, so
 * this is belt and braces for the crawlers that read it literally.
 */
function disallowedPaths(): string[] {
  const paths: string[] = [];

  for (const prefix of localePrefixes()) {
    for (const area of PRIVATE_AREAS) {
      const path = `${prefix}${area}`;
      /* `/api` stays a plain prefix so `/api/...` is blocked whole. */
      if (area === "/api") {
        paths.push(`${path}/`);
        continue;
      }
      paths.push(path, `${path}/`);
    }
  }

  return paths;
}

/**
 * @brief Describes the crawl rules and points crawlers at `/sitemap.xml`.
 *
 * @description
 * The storefront is open, in every language; everything behind a sign-in is
 * closed, in every language. Hindi pages share the same guards as the English
 * ones, so their URLs get the same rules instead of being an open side door.
 *
 * @returns {MetadataRoute.Robots} The robots.txt rules
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: ["/", "/contact", "/suggestions"],
        disallow: disallowedPaths(),
      },
    ],
    sitemap: `${SITE_URL}/sitemap.xml`,
    host: SITE_URL,
  };
}
