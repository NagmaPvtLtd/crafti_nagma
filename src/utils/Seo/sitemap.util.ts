import type { RowDataPacket } from "mysql2";
import { unstable_cache } from "next/cache";

import { getPool } from "../../lib/Database/main.db";
import { ONE_DAY } from "../TTL.util";

/* -------------------------------------------------------------------------- */
/*  Sitemap catalogue — every public shelf and product, expressed as the same  */
/*  locale-free paths the storefront links to.                                */
/* -------------------------------------------------------------------------- */

export type SitemapPath = {
  /** Locale-free path, e.g. `/collections/hampers/gift-sets/rose-bouquet`. */
  path: string;
  /**
   * Row's last update as an ISO string, when the table records one.
   *
   * A string, not a `Date`: the list is served from the Next data cache, which
   * keeps a JSON copy, so a `Date` would come back as a string from the second
   * hit onwards. Typing it as a string keeps the value honest on every hit.
   */
  lastModified: string | null;
};

interface CategorySitemapRow extends RowDataPacket {
  slug: string;
  parent_slug: string | null;
  updated_at: Date | null;
}

interface ProductSitemapRow extends RowDataPacket {
  code: string;
  updated_at: Date | null;
  root_slug: string | null;
  sub_slug: string | null;
}

const CATEGORY_SITEMAP_SQL = `
  SELECT c.slug, par.slug AS parent_slug, c.updated_at
    FROM categories c
    LEFT JOIN categories par ON par.id = c.parent_id
   ORDER BY c.name ASC`;

/* One row per active product, with the shelf pair its canonical URL uses: a
   subcategory link wins, otherwise the root link, otherwise `all` — the same
   precedence `buildProductHref()` applies on the storefront. */
const PRODUCT_SITEMAP_SQL = `
  SELECT p.code, p.updated_at,
         (SELECT par.slug
            FROM product_categories pc
            JOIN categories c ON c.id = pc.category_id
            JOIN categories par ON par.id = c.parent_id
           WHERE pc.product_id = p.id
           ORDER BY c.name ASC
           LIMIT 1)                                                 AS sub_root_slug,
         (SELECT c.slug
            FROM product_categories pc
            JOIN categories c ON c.id = pc.category_id
           WHERE pc.product_id = p.id AND c.parent_id IS NULL
           ORDER BY c.name ASC
           LIMIT 1)                                                 AS own_root_slug,
         (SELECT c.slug
            FROM product_categories pc
            JOIN categories c ON c.id = pc.category_id
           WHERE pc.product_id = p.id AND c.parent_id IS NOT NULL
           ORDER BY c.name ASC
           LIMIT 1)                                                 AS sub_slug
    FROM products p
   WHERE p.status = 'active'
     AND EXISTS (SELECT 1 FROM product_variants v
                  WHERE v.product_id = p.id AND v.status = 'active')
   ORDER BY p.updated_at DESC, p.created_at DESC`;

/**
 * @brief Reads every category and active product that belongs in the sitemap.
 * @description Fails soft: when the catalogue cannot be read the caller still
 *              gets an empty list, so `/sitemap.xml` keeps serving the static
 *              pages instead of failing.
 * @returns {Promise<SitemapPath[]>} Locale-free paths with their last update
 */
export async function loadSitemapPaths(): Promise<SitemapPath[]> {
  try {
    const pool = await getPool();
    const conn = await pool.getConnection();

    try {
      const [categoryRows] = await conn.query<CategorySitemapRow[]>(
        CATEGORY_SITEMAP_SQL,
      );
      const [productRows] = await conn.query<ProductSitemapRow[]>(
        PRODUCT_SITEMAP_SQL,
      );

      const entries: SitemapPath[] = [];

      for (const row of categoryRows) {
        entries.push({
          path: row.parent_slug
            ? `/collections/${row.parent_slug}/${row.slug}`
            : `/collections/${row.slug}`,
          lastModified: row.updated_at
            ? new Date(row.updated_at).toISOString()
            : null,
        });
      }

      for (const row of productRows) {
        const root = row.sub_root_slug ?? row.own_root_slug ?? "all";
        const sub = row.sub_slug ?? "all";
        entries.push({
          path: `/collections/${root}/${sub}/${encodeURIComponent(row.code)}`,
          lastModified: row.updated_at
            ? new Date(row.updated_at).toISOString()
            : null,
        });
      }

      return entries;
    } finally {
      conn.release();
    }
  } catch (err) {
    console.error("[SEO - SITEMAP]", err);
    return [];
  }
}

/** Marks a catalogue read that came back empty, so the cache never stores it. */
class EmptyCatalogueError extends Error {
  constructor() {
    super("The sitemap catalogue came back empty");
    this.name = "EmptyCatalogueError";
  }
}

/* -------------------------------------------------------------------------- */
/*  The catalogue half of /sitemap.xml, read at most once a day.              */
/*                                                                            */
/*  The page is public, unauthenticated and identical for every visitor, so   */
/*  a crawler gains nothing by making it re-run the catalogue queries. The    */
/*  product query alone carries three correlated subqueries per row: at 250   */
/*  products one hit is roughly a thousand subquery executions, and an SEO    */
/*  tool polling twenty times a day would repeat that twenty times.           */
/*                                                                            */
/*  `unstable_cache` stores the result in the Next data cache, which every    */
/*  request and every process share (a module-level Map would only help one   */
/*  instance). The cost is a delay: a product published after the last read   */
/*  joins the sitemap up to a day later, which is the deliberate trade for a  */
/*  sitemap — crawlers re-read on their own schedule, and the product stays   */
/*  reachable through /collections meanwhile. THIS is the one place to change */
/*  the window.                                                              */
/* -------------------------------------------------------------------------- */
const readCatalogueCached = unstable_cache(
  async (): Promise<SitemapPath[]> => {
    const paths = await loadSitemapPaths();

    /* `loadSitemapPaths` fails soft with `[]`, and caching that empty list
       would blank the catalogue half for a whole day after a database blip.
       Throwing keeps it out of the cache — `unstable_cache` stores results,
       never rejections — and `loadSitemapPathsCached` answers from a live
       read instead. A catalogue that is genuinely empty simply is not cached
       until its first row exists. */
    if (paths.length === 0) throw new EmptyCatalogueError();

    return paths;
  },
  ["sitemap:catalogue"],
  { revalidate: ONE_DAY, tags: ["sitemap"] },
);

/**
 * @brief Reads the sitemap catalogue through the shared daily cache.
 * @description Serves the cached list when there is one and falls back to a
 *              live read otherwise, so neither a database outage nor a failed
 *              cache write can leave `/sitemap.xml` blank for a day.
 * @returns {Promise<SitemapPath[]>} Locale-free paths with their last update
 */
export async function loadSitemapPathsCached(): Promise<SitemapPath[]> {
  try {
    return await readCatalogueCached();
  } catch (err) {
    if (!(err instanceof EmptyCatalogueError)) {
      console.error("[SEO - SITEMAP CACHE]", err);
    }

    return loadSitemapPaths();
  }
}
