import type { RowDataPacket } from "mysql2";

import { getPool } from "../../lib/Database/main.db";
import {
  readCachedJson,
  writeCachedJson,
} from "../../lib/Redis/redisCache.util";
import { RedisKeyService } from "../../services/RedisKey.service";
import { SITE_NAME } from "./seo.util";

/* -------------------------------------------------------------------------- */
/*  Catalogue SEO — the dynamic storefront routes (category, subcategory and  */
/*  product) read their title, description and cover photo straight from the  */
/*  catalogue, so metadata follows the manager's own copy instead of a        */
/*  hard-coded string. Every lookup fails soft: a metadata read must never    */
/*  take a page down, so a database error returns `null` and the page keeps a */
/*  sensible fallback.                                                        */
/* -------------------------------------------------------------------------- */

export type CategorySeo = {
  name: string;
  slug: string;
  parentName: string | null;
  parentSlug: string | null;
  productCount: number;
  imageUrl: string | null;
};

export type ProductSeo = {
  code: string;
  name: string;
  sku: string | null;
  metaTitle: string | null;
  metaDescription: string | null;
  briefDescription: string | null;
  description: string | null;
  imageUrl: string | null;
  categoryName: string | null;
  categorySlug: string | null;
  subcategoryName: string | null;
  subcategorySlug: string | null;
};

interface CategorySeoRow extends RowDataPacket {
  name: string;
  slug: string;
  parent_name: string | null;
  parent_slug: string | null;
  product_count: number | string;
  thumbnail_url: string | null;
}

interface ProductSeoRow extends RowDataPacket {
  id: string;
  code: string;
  name: string;
  meta_title: string | null;
  meta_description: string | null;
  brief_description: string | null;
  description: string | null;
}

interface VariantSeoRow extends RowDataPacket {
  id: string;
  sku: string;
}

interface ImageSeoRow extends RowDataPacket {
  url: string;
}

interface CategoryLinkSeoRow extends RowDataPacket {
  name: string;
  slug: string;
  parent_id: string | null;
  parent_name: string | null;
  parent_slug: string | null;
}

/* A root shelf counts and illustrates itself plus its subcategories, matching
   what the collections page shows when that root is opened. */
const CATEGORY_SQL = `
  SELECT c.id, c.name, c.slug, c.parent_id,
         par.name AS parent_name,
         par.slug AS parent_slug,
         (SELECT COUNT(DISTINCT pc.product_id)
            FROM product_categories pc
            JOIN products p ON p.id = pc.product_id AND p.status = 'active'
           WHERE pc.category_id = c.id
              OR (c.parent_id IS NULL AND pc.category_id IN (
                    SELECT child.id FROM categories child
                     WHERE child.parent_id = c.id)))                 AS product_count,
         (SELECT f.url
            FROM product_categories pc2
            JOIN products p2 ON p2.id = pc2.product_id AND p2.status = 'active'
            JOIN product_variants v2 ON v2.product_id = p2.id AND v2.status = 'active'
            JOIN imagekit_files f ON f.entity_id = v2.id
             AND f.entity_type = 'product_variant'
             AND f.file_purpose = 'product_variant_image'
           WHERE pc2.category_id = c.id
              OR (c.parent_id IS NULL AND pc2.category_id IN (
                    SELECT child.id FROM categories child
                     WHERE child.parent_id = c.id))
           ORDER BY p2.is_featured DESC, v2.is_featured DESC,
                    f.sort_order ASC, f.created_at ASC, f.id ASC
           LIMIT 1)                                                 AS thumbnail_url
    FROM categories c
    LEFT JOIN categories par ON par.id = c.parent_id
   WHERE c.slug = ?
   LIMIT 1`;

const PRODUCT_SQL = `
  SELECT p.id, p.code, p.name, p.meta_title, p.meta_description,
         p.brief_description, p.description
    FROM products p
   WHERE p.status = 'active'
     AND (p.code = ? OR p.slug = ? OR p.id = ?
          OR p.id IN (SELECT pv.product_id
                        FROM product_variants pv
                       WHERE pv.sku = ?))
   LIMIT 1`;

/* The version the page opens on: the one named in `?variant=` when it is still
   on sale, otherwise the featured one, otherwise the first active one. */
const VARIANT_SQL = `
  SELECT v.id, v.sku
    FROM product_variants v
   WHERE v.product_id = ?
   ORDER BY (v.sku = ? AND v.status = 'active') DESC,
            (v.is_featured = 1 AND v.status = 'active') DESC,
            (v.status = 'active') DESC,
            v.created_at ASC, v.id ASC
   LIMIT 1`;

const VARIANT_IMAGE_SQL = `
  SELECT f.url
    FROM imagekit_files f
   WHERE f.entity_type = 'product_variant'
     AND f.file_purpose = 'product_variant_image'
     AND f.entity_id = ?
   ORDER BY f.sort_order ASC, f.created_at ASC, f.id ASC
   LIMIT 1`;

const PRODUCT_IMAGE_SQL = `
  SELECT f.url
    FROM imagekit_files f
   WHERE f.entity_type = 'product'
     AND f.entity_id = ?
   ORDER BY f.sort_order ASC, f.created_at ASC, f.id ASC
   LIMIT 1`;

const PRODUCT_CATEGORY_SQL = `
  SELECT c.name, c.slug, c.parent_id,
         par.name AS parent_name, par.slug AS parent_slug
    FROM product_categories pc
    JOIN categories c ON c.id = pc.category_id
    LEFT JOIN categories par ON par.id = c.parent_id
   WHERE pc.product_id = ?
   ORDER BY c.name ASC`;

/**
 * @brief Collapses copy into one clean line of at most `max` characters.
 * @param {string} value - Raw copy
 * @param {number} max - Character budget
 * @returns {string} Single-line, trimmed, ellipsised text
 */
export function plainText(value: string, max: number): string {
  const text = value.replace(/\s+/g, " ").trim();
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}

/** The title a category page uses: its own name, branded once. */
export function categorySeoTitle(seo: CategorySeo): string {
  return seo.parentName
    ? `${seo.name} — ${seo.parentName} | ${SITE_NAME}`
    : `${seo.name} — Handmade Collection | ${SITE_NAME}`;
}

/** The description a category page uses, quoting how many pieces it holds. */
export function categorySeoDescription(seo: CategorySeo): string {
  const count =
    seo.productCount > 0
      ? `${seo.productCount} handmade ${seo.productCount === 1 ? "piece" : "pieces"}`
      : "Handmade pieces";
  const where = seo.parentName ? `${seo.name} in ${seo.parentName}` : seo.name;

  return plainText(
    `Shop ${where} by ${SITE_NAME} — ${count}, made to order and shipped across India.`,
    200,
  );
}

/**
 * @brief The title a product page uses.
 * @description The manager's meta title wins; without one the product name is
 *              branded exactly once.
 * @param {ProductSeo} seo - Product SEO data
 * @returns {string} Page title
 */
export function productSeoTitle(seo: ProductSeo): string {
  const meta = seo.metaTitle?.trim();
  if (meta) return meta;
  return `${seo.name} | ${SITE_NAME}`;
}

/**
 * @brief The description a product page uses.
 * @description Manager meta description → short description → full description,
 *              truncated to one line that fits a search result.
 * @param {ProductSeo} seo - Product SEO data
 * @returns {string} Meta description
 */
export function productSeoDescription(seo: ProductSeo): string {
  const source =
    seo.metaDescription?.trim() ||
    seo.briefDescription?.trim() ||
    seo.description?.trim();

  if (source) return plainText(source, 200);

  return plainText(
    `Handmade ${seo.name} by ${SITE_NAME} — made to order, crafted by hand and shipped across India.`,
    200,
  );
}

const CATEGORY_SEO_LOG_LABEL = "SEO - CATEGORY CACHE";
const PRODUCT_SEO_LOG_LABEL = "SEO - PRODUCT CACHE";

/**
 * @brief Loads one category shelf (root or subcategory) for its metadata.
 * @param {string} slug - Category slug from the URL
 * @param {string | null} parentSlug - When given, the shelf must belong to this root
 * @returns {Promise<CategorySeo | null>} The shelf, or `null` when unknown / on error
 */
async function loadCategory(
  slug: string,
  parentSlug: string | null,
): Promise<CategorySeo | null> {
  const cacheKey = RedisKeyService.seoCategory(parentSlug, slug);
  const cached = await readCachedJson<{ value: CategorySeo | null }>(
    cacheKey.redis_key,
    CATEGORY_SEO_LOG_LABEL,
  );
  if (cached) return cached.value;

  try {
    const pool = await getPool();
    const conn = await pool.getConnection();

    try {
      const [rows] = await conn.query<CategorySeoRow[]>(CATEGORY_SQL, [slug]);
      const row = rows[0];
      const parentMatches =
        parentSlug === null || (row?.parent_slug ?? "") === parentSlug;

      const result: CategorySeo | null =
        row && parentMatches
          ? {
              name: row.name,
              slug: row.slug,
              parentName: row.parent_name,
              parentSlug: row.parent_slug,
              productCount: Number(row.product_count ?? 0),
              imageUrl: row.thumbnail_url,
            }
          : null;

      await writeCachedJson(
        cacheKey.redis_key,
        cacheKey.redis_ttl,
        { value: result },
        CATEGORY_SEO_LOG_LABEL,
      );
      return result;
    } finally {
      conn.release();
    }
  } catch (err) {
    console.error("[SEO - CATEGORY]", err);
    return null;
  }
}

/**
 * @brief Canonical-cased slug for a root category, when the URL's case differs.
 * @param {string} slug - Slug from the URL
 * @returns {Promise<CategorySeo | null>} The shelf, or `null`
 */
export async function getCategorySeo(slug: string): Promise<CategorySeo | null> {
  return loadCategory(slug, null);
}

/**
 * @brief Loads one subcategory for its metadata, verifying its parent shelf.
 * @param {string} categorySlug - Root category slug from the URL
 * @param {string} subcategorySlug - Subcategory slug from the URL
 * @returns {Promise<CategorySeo | null>} The shelf, or `null` when unknown / on error
 */
export async function getSubcategorySeo(
  categorySlug: string,
  subcategorySlug: string,
): Promise<CategorySeo | null> {
  return loadCategory(subcategorySlug, categorySlug);
}

/**
 * @brief Loads one active product (and the first photo of the version on
 *        screen) for its metadata and Open Graph card.
 * @param {string} ref - Product code, slug or id
 * @param {string | null} variantSku - `?variant=` from the URL, when present
 * @returns {Promise<ProductSeo | null>} The product, or `null` when unknown / on error
 */
export async function getProductSeo(
  ref: string,
  variantSku: string | null = null,
): Promise<ProductSeo | null> {
  const cacheKey = RedisKeyService.seoProduct(ref, variantSku);
  const cached = await readCachedJson<{ value: ProductSeo | null }>(
    cacheKey.redis_key,
    PRODUCT_SEO_LOG_LABEL,
  );
  if (cached) return cached.value;

  try {
    const pool = await getPool();
    const conn = await pool.getConnection();

    try {
      const [productRows] = await conn.query<ProductSeoRow[]>(PRODUCT_SQL, [
        ref,
        ref,
        ref,
        ref,
      ]);
      const product = productRows[0];

      let result: ProductSeo | null = null;

      if (product) {
        /* A variant SKU in the path is the version the page opens on too. */
        const [variantRows] = await conn.query<VariantSeoRow[]>(VARIANT_SQL, [
          product.id,
          variantSku || ref,
        ]);
        const variant = variantRows[0] ?? null;

        let [imageRows] = variant
          ? await conn.query<ImageSeoRow[]>(VARIANT_IMAGE_SQL, [variant.id])
          : [[] as ImageSeoRow[], []];

        /* A variant without photos falls back to the product's own gallery,
           exactly like the product page does. */
        if (imageRows.length === 0) {
          [imageRows] = await conn.query<ImageSeoRow[]>(PRODUCT_IMAGE_SQL, [
            product.id,
          ]);
        }

        const [linkRows] = await conn.query<CategoryLinkSeoRow[]>(
          PRODUCT_CATEGORY_SQL,
          [product.id],
        );
        const subLink =
          linkRows.find((link) => link.parent_id !== null) ?? null;
        const rootLink =
          linkRows.find((link) => link.parent_id === null) ?? null;

        result = {
          code: product.code,
          name: product.name,
          sku: variant?.sku ?? null,
          metaTitle: product.meta_title,
          metaDescription: product.meta_description,
          briefDescription: product.brief_description,
          description: product.description,
          imageUrl: imageRows[0]?.url ?? null,
          categoryName: subLink ? subLink.parent_name : (rootLink?.name ?? null),
          categorySlug: subLink ? subLink.parent_slug : (rootLink?.slug ?? null),
          subcategoryName: subLink?.name ?? null,
          subcategorySlug: subLink?.slug ?? null,
        };
      }

      await writeCachedJson(
        cacheKey.redis_key,
        cacheKey.redis_ttl,
        { value: result },
        PRODUCT_SEO_LOG_LABEL,
      );
      return result;
    } finally {
      conn.release();
    }
  } catch (err) {
    console.error("[SEO - PRODUCT]", err);
    return null;
  }
}
