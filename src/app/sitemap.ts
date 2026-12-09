import type { MetadataRoute } from "next";

import { SITE_URL, localeAlternates } from "../utils/Seo/seo.util";
import { loadSitemapPathsCached } from "../utils/Seo/sitemap.util";

/* -------------------------------------------------------------------------- */
/*  /sitemap.xml — public storefront only.                                    */
/*                                                                            */
/*  Admin, manager, dashboard, cart, login and offline are deliberately left  */
/*  out: they are either behind auth or no business of a search engine.       */
/* -------------------------------------------------------------------------- */

/**
 * Rendered per request, never at build time.
 *
 * The catalogue half of the sitemap needs a database, and `next build` runs in
 * CI without one: the DB bootstrap calls `process.exit(1)` when it cannot
 * connect, which no `try/catch` can absorb and which killed the build worker.
 * Rendering on request keeps the build database-free and also lets the list
 * follow the catalogue between deploys.
 *
 * The catalogue read itself is cached for a day in `loadSitemapPathsCached`,
 * so rendering per request no longer means querying per request. A
 * `force-dynamic` route is pinned to `revalidate = 0` (Next forces it), so an
 * `export const revalidate` here would do nothing: the matching
 * `Cache-Control` for crawlers is set in `next.config.ts` instead.
 */
export const dynamic = "force-dynamic";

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
  { path: "/suggestions", priority: 0.5, changeFrequency: "monthly" },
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
  const catalogue = await loadSitemapPathsCached();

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
