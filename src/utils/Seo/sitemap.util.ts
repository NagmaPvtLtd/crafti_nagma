import type { RowDataPacket } from "mysql2";
import { unstable_cache } from "next/cache";

import { getPool } from "../../lib/Database/main.db";
import { ONE_DAY } from "../TTL.util";
import {
  getCategoryPath,
  getProductPath,
  getSubCategoryPath,
  getVariantPath,
} from "../Url/url.util";

/* -------------------------------------------------------------------------- */
/*  Sitemap catalogue — every public shelf and canonical product URL, as the  */
/*  same locale-free paths the storefront links to.                           */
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
  slug: string;
  updated_at: Date | null;
  sub_root_slug: string | null;
  own_root_slug: string | null;
  sub_slug: string | null;
}

interface VariantSitemapRow extends RowDataPacket {
  product_slug: string;
  sku: string;
  updated_at: Date | null;
  sub_root_slug: string | null;
  own_root_slug: string | null;
  sub_slug: string | null;
}

const CATEGORY_SITEMAP_SQL = `
  SELECT c.slug, par.slug AS parent_slug, c.updated_at
    FROM categories c
    LEFT JOIN categories par ON par.id = c.parent_id
   ORDER BY c.name ASC`;

const SHELF_COLUMNS = `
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
           LIMIT 1)                                                 AS sub_slug`;

const PRODUCT_SITEMAP_SQL = `
  SELECT p.slug, p.updated_at,
         ${SHELF_COLUMNS}
    FROM products p
   WHERE p.status = 'active'
     AND EXISTS (SELECT 1 FROM product_variants v
                  WHERE v.product_id = p.id AND v.status = 'active')
   ORDER BY p.updated_at DESC, p.created_at DESC`;

const VARIANT_SITEMAP_SQL = `
  SELECT p.slug AS product_slug, v.sku, v.updated_at,
         ${SHELF_COLUMNS}
    FROM product_variants v
    JOIN products p ON p.id = v.product_id
   WHERE v.status = 'active'
     AND p.status = 'active'
   ORDER BY v.updated_at DESC, v.created_at DESC`;

function shelfPath(
  rootSlug: string | null | undefined,
  subSlug: string | null | undefined,
): [string, string] {
  return [rootSlug ?? "all", subSlug ?? "all"];
}

/**
 * @brief Reads every category, base product and unique-content variant that
 *        belongs in the sitemap.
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
      const [variantRows] = await conn.query<VariantSitemapRow[]>(
        VARIANT_SITEMAP_SQL,
      );

      const entries: SitemapPath[] = [];

      for (const row of categoryRows) {
        entries.push({
          path: row.parent_slug
            ? getSubCategoryPath(row.parent_slug, row.slug)
            : getCategoryPath(row.slug),
          lastModified: row.updated_at
            ? new Date(row.updated_at).toISOString()
            : null,
        });
      }

      for (const row of productRows) {
        const [root, sub] = shelfPath(
          row.sub_root_slug ?? row.own_root_slug,
          row.sub_slug,
        );
        entries.push({
          path: getProductPath(root, sub, row.slug),
          lastModified: row.updated_at
            ? new Date(row.updated_at).toISOString()
            : null,
        });
      }

      for (const row of variantRows) {
        const [root, sub] = shelfPath(
          row.sub_root_slug ?? row.own_root_slug,
          row.sub_slug,
        );
        entries.push({
          path: getVariantPath(root, sub, row.product_slug, row.sku),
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

const readCatalogueCached = unstable_cache(
  async (): Promise<SitemapPath[]> => {
    const paths = await loadSitemapPaths();
    if (paths.length === 0) throw new EmptyCatalogueError();
    return paths;
  },
  ["sitemap:catalogue:v2"],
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
