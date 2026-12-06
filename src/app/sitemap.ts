import type { MetadataRoute } from "next";

import { SITE_URL, localeAlternates } from "../utils/Seo/seo.util";
import { loadSitemapPaths } from "../utils/Seo/sitemap.util";

/* -------------------------------------------------------------------------- */
/*  /sitemap.xml — public storefront only.                                    */
/*                                                                            */
/*  Admin, manager, dashboard, cart, login and offline are deliberately left  */
/*  out: they are either behind auth or no business of a search engine.       */
/* -------------------------------------------------------------------------- */

/** Rebuilt hourly instead of pinned to the deploy, so new products appear. */
export const revalidate = 3600;

/** Sitemap links must be absolute; the metadata helpers return site-relative paths. */
function absoluteLanguages(path: string): Record<string, string> {
  return Object.fromEntries(
    Object.entries(localeAlternates(path)).map(([code, value]) => [
      code,
      `${SITE_URL}${value}`,
    ]),
  );
}

const STATIC_ROUTES: {
  path: string;
  priority: number;
  changeFrequency: "daily" | "weekly" | "monthly";
}[] = [
  { path: "/", priority: 1, changeFrequency: "daily" },
  { path: "/collections", priority: 0.9, changeFrequency: "daily" },
  { path: "/categories", priority: 0.8, changeFrequency: "weekly" },
  { path: "/search", priority: 0.5, changeFrequency: "weekly" },
  { path: "/about", priority: 0.6, changeFrequency: "monthly" },
  { path: "/how-it-is-made", priority: 0.6, changeFrequency: "monthly" },
  { path: "/care-guide", priority: 0.6, changeFrequency: "monthly" },
  { path: "/contact", priority: 0.7, changeFrequency: "monthly" },
  { path: "/policy/privacy", priority: 0.3, changeFrequency: "monthly" },
  {
    path: "/policy/terms-of-service",
    priority: 0.3,
    changeFrequency: "monthly",
  },
  {
    path: "/policy/cancellation-refund",
    priority: 0.3,
    changeFrequency: "monthly",
  },
];

/**
 * @brief Builds the storefront sitemap: every static page plus each category
 *        shelf and active product, with its English and Hindi alternates.
 * @returns {Promise<MetadataRoute.Sitemap>} Sitemap entries
 */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const catalogue = await loadSitemapPaths();

  const staticEntries: MetadataRoute.Sitemap = STATIC_ROUTES.map((route) => ({
    url: `${SITE_URL}${route.path}`,
    changeFrequency: route.changeFrequency,
    priority: route.priority,
    alternates: { languages: absoluteLanguages(route.path) },
  }));

  const catalogueEntries: MetadataRoute.Sitemap = catalogue.map((entry) => ({
    url: `${SITE_URL}${entry.path}`,
    lastModified: entry.lastModified ?? undefined,
    changeFrequency: "weekly",
    priority: entry.path.split("/").filter(Boolean).length >= 5 ? 0.7 : 0.8,
    alternates: { languages: absoluteLanguages(entry.path) },
  }));

  return [...staticEntries, ...catalogueEntries];
}
