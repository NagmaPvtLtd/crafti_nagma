import type { RowDataPacket } from "mysql2";

import { getPool } from "../../lib/Database/main.db";

/* -------------------------------------------------------------------------- */
/*  Sitemap catalogue — every public shelf and product, expressed as the same  */
/*  locale-free paths the storefront links to.                                */
/* -------------------------------------------------------------------------- */

export type SitemapPath = {
  /** Locale-free path, e.g. `/collections/hampers/gift-sets/rose-bouquet`. */
  path: string;
  /** Row's last update, when the table records one. */
  lastModified: Date | null;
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
          lastModified: row.updated_at ? new Date(row.updated_at) : null,
        });
      }

      for (const row of productRows) {
        const root = row.sub_root_slug ?? row.own_root_slug ?? "all";
        const sub = row.sub_slug ?? "all";
        entries.push({
          path: `/collections/${root}/${sub}/${encodeURIComponent(row.code)}`,
          lastModified: row.updated_at ? new Date(row.updated_at) : null,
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
