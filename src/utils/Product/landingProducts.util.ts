/**
 * The landing strip's product picker.
 *
 * The collections endpoint answers the catalogue page, so it carries every
 * active product, the category tree, search metadata and price bounds. The
 * landing strip only needs 20 cards, so this module does the same display-
 * variant / photo / href resolution over a deliberately small candidate set:
 * every featured product first (in catalogue order), then random products that
 * are not featured. That keeps the landing request light and its payload flat.
 */

import type { RowDataPacket } from "mysql2/promise";

import { getPool } from "../../lib/Database/main.db";
import { toNumber } from "../Formator/toNumber.util";
import { buildProductHref } from "./productHref.util";
import { LANDING_STRIP_SLOTS } from "./landingProducts.constants";
import type {
  CollectionCategoryRef,
  LandingProduct,
} from "../../types/Collection.types";

interface LandingRow extends RowDataPacket {
  id: string;
  code: string;
  slug: string;
  name: string;
  brief_description: string | null;
}

interface DisplayVariantRow extends RowDataPacket {
  product_id: string;
  id: string;
  sku: string;
  is_featured: number | boolean;
}

interface ReviewAggregateRow extends RowDataPacket {
  product_id: string;
  review_count: number | string;
  review_average: number | string | null;
}

interface VariantImageRow extends RowDataPacket {
  product_id: string;
  entity_id: string;
  url: string;
}

interface ProductCategoryRow extends RowDataPacket {
  product_id: string;
  id: string;
  name: string;
  slug: string;
  parent_id: string | null;
  parent_name: string | null;
  parent_slug: string | null;
}

/*
 * SQL twin of `isCompleteVariant`: a variant is sellable only when it fills
 * exactly one ACTIVE value of every ACTIVE option of its product. Same rule as
 * COMPLETE_VARIANT in /api/public/collections/route.ts, so the strip and the
 * collections card quote the same version the product page opens on.
 */
const COMPLETE_VARIANT = (variant: string) => `(
  (SELECT COUNT(*) FROM variant_option_values cv
    WHERE cv.variant_id = ${variant}.id) =
  (SELECT COUNT(DISTINCT cpov.option_id)
     FROM variant_option_values cv
     JOIN product_option_values cpov ON cpov.id = cv.option_value_id
     JOIN product_options cpo ON cpo.id = cpov.option_id
    WHERE cv.variant_id = ${variant}.id
      AND cpo.product_id = ${variant}.product_id
      AND cpo.status = 'active' AND cpov.status = 'active')
  AND (SELECT COUNT(DISTINCT cpov.option_id)
     FROM variant_option_values cv
     JOIN product_option_values cpov ON cpov.id = cv.option_value_id
     JOIN product_options cpo ON cpo.id = cpov.option_id
    WHERE cv.variant_id = ${variant}.id
      AND cpo.product_id = ${variant}.product_id
      AND cpo.status = 'active' AND cpov.status = 'active') =
  (SELECT COUNT(*) FROM product_options apo
    WHERE apo.product_id = ${variant}.product_id
      AND apo.status = 'active')
)`;

const ACTIVE_VARIANT_EXISTS = `
  EXISTS (SELECT 1
            FROM product_variants v
           WHERE v.product_id = p.id
             AND v.status = 'active'
             AND ${COMPLETE_VARIANT("v")})`;

/*
 * A product with no active variant has no card version to show, so it is
 * never a candidate for the strip. is_featured is nullable in older rows;
 * COALESCE keeps those rows in the random pool instead of dropping them.
 */
const BASE_SELECT = `
  SELECT p.id, p.code, p.slug, p.name, p.brief_description
    FROM products p
   WHERE p.status = 'active'
     AND ${ACTIVE_VARIANT_EXISTS}`;

const FEATURED_SELECT = `
  ${BASE_SELECT}
     AND COALESCE(p.is_featured, 0) = 1
   ORDER BY p.orders_count DESC, p.created_at DESC
   LIMIT ?`;

/* The filler draw is random across every non-featured product that can be
   sold; `is_featured = 0` also makes a duplicate of a featured pick impossible. */
const FILLER_SELECT = `
  ${BASE_SELECT}
     AND COALESCE(p.is_featured, 0) = 0
   ORDER BY RAND()
   LIMIT ?`;

/*
 * Same rule as the collections route and the product page: the card shows the
 * version the product URL opens — featured variant first, then the first active
 * variant (oldest first). Keep this in sync with DISPLAY_VARIANT_SELECT in
 * /api/public/collections/route.ts.
 */
const DISPLAY_VARIANT_SELECT = `
  SELECT v.product_id, v.id, v.sku, v.is_featured
  FROM product_variants v
  WHERE v.product_id IN (?) AND v.status = 'active'
    AND ${COMPLETE_VARIANT("v")}
  ORDER BY v.product_id ASC, v.is_featured DESC, v.created_at ASC, v.id ASC`;

const VARIANT_IMAGE_SELECT = `
  SELECT v.product_id, f.entity_id, f.url
  FROM imagekit_files f
  JOIN product_variants v ON v.id = f.entity_id
  WHERE f.entity_type = 'product_variant'
    AND f.file_purpose = 'product_variant_image'
    AND v.product_id IN (?)
    AND ${COMPLETE_VARIANT("v")}
  ORDER BY v.product_id ASC, f.sort_order ASC, f.created_at ASC, f.id ASC`;

/*
 * Product → category links for just the chosen cards. A product can belong to
 * a root and a subcategory; the storefront URL prefers the subcategory so the
 * breadcrumb opens on the deepest page the product is actually listed in.
 */
const PRODUCT_CATEGORY_SELECT = `
  SELECT pc.product_id,
         c.id, c.name, c.slug, c.parent_id,
         par.name AS parent_name, par.slug AS parent_slug
    FROM product_categories pc
    JOIN categories c ON c.id = pc.category_id
    LEFT JOIN categories par ON par.id = c.parent_id
   WHERE pc.product_id IN (?)
   ORDER BY c.name ASC`;

/* Product-wide rating, matching the collection cards: every visible review
   across every variant, not just the display variant's. */
const REVIEW_AGGREGATE_SELECT = `
  SELECT product_id,
         COUNT(*) AS review_count,
         ROUND(AVG(rating), 2) AS review_average
    FROM product_reviews
   WHERE product_id IN (?) AND is_hidden = 0
   GROUP BY product_id`;

function categoryRefs(links: ProductCategoryRow[]): {
  category: CollectionCategoryRef | null;
  subcategory: CollectionCategoryRef | null;
} {
  const subLink = links.find((link) => link.parent_id !== null) ?? null;
  const rootLink = links.find((link) => link.parent_id === null) ?? null;

  if (subLink) {
    return {
      subcategory: {
        id: subLink.id,
        name: subLink.name,
        slug: subLink.slug,
      },
      category: {
        id: subLink.parent_id ?? "",
        name: subLink.parent_name ?? "",
        slug: subLink.parent_slug ?? "",
      },
    };
  }

  if (rootLink) {
    return {
      category: {
        id: rootLink.id,
        name: rootLink.name,
        slug: rootLink.slug,
      },
      subcategory: null,
    };
  }

  return { category: null, subcategory: null };
}

/**
 * @brief Picks the landing strip's cards.
 * @description Featured products come first in catalogue order, then random
 *              non-featured products fill the remaining slots. The result is
 *              at most `limit` items and contains no duplicates.
 *
 * @param {number} [limit] - Maximum cards to return (defaults to 20).
 * @returns {Promise<LandingProduct[]>} Storefront-ready cards.
 */
export async function getLandingProducts(
  limit: number = LANDING_STRIP_SLOTS,
): Promise<LandingProduct[]> {
  const pool = await getPool();
  const conn = await pool.getConnection();

  try {
    const [featuredRows] = await conn.query<LandingRow[]>(FEATURED_SELECT, [
      limit,
    ]);

    const remaining = Math.max(0, limit - featuredRows.length);
    let fillerRows: LandingRow[] = [];
    if (remaining > 0) {
      [fillerRows] = await conn.query<LandingRow[]>(FILLER_SELECT, [remaining]);
    }

    /* The two queries cannot overlap while is_featured holds still, but a
       product toggled between them must still never appear twice. */
    const seen = new Set<string>();
    const rows = [...featuredRows, ...fillerRows].filter((row) => {
      if (seen.has(row.id)) return false;
      seen.add(row.id);
      return true;
    });
    if (rows.length === 0) return [];

    const productIds = rows.map((row) => row.id);

    const [variantRows] = await conn.query<DisplayVariantRow[]>(
      DISPLAY_VARIANT_SELECT,
      [productIds],
    );
    const [imageRows] = await conn.query<VariantImageRow[]>(
      VARIANT_IMAGE_SELECT,
      [productIds],
    );
    const [linkRows] = await conn.query<ProductCategoryRow[]>(
      PRODUCT_CATEGORY_SELECT,
      [productIds],
    );
    const [reviewRows] = await conn.query<ReviewAggregateRow[]>(
      REVIEW_AGGREGATE_SELECT,
      [productIds],
    );

    /* The SELECT is ordered so the first row per product is its display variant. */
    const displayByProduct = new Map<string, DisplayVariantRow>();
    for (const variant of variantRows) {
      if (!displayByProduct.has(variant.product_id)) {
        displayByProduct.set(variant.product_id, variant);
      }
    }

    const imagesByVariant = new Map<string, string[]>();
    const imagesByProduct = new Map<string, string[]>();
    const addImage = (map: Map<string, string[]>, key: string, url: string) => {
      const list = map.get(key) ?? [];
      if (!list.includes(url)) {
        list.push(url);
        map.set(key, list);
      }
    };
    for (const image of imageRows) {
      addImage(imagesByVariant, image.entity_id, image.url);
      addImage(imagesByProduct, image.product_id, image.url);
    }

    const linksByProduct = new Map<string, ProductCategoryRow[]>();
    for (const link of linkRows) {
      const list = linksByProduct.get(link.product_id) ?? [];
      list.push(link);
      linksByProduct.set(link.product_id, list);
    }

    const reviewsByProduct = new Map<string, ReviewAggregateRow>();
    for (const review of reviewRows) {
      reviewsByProduct.set(review.product_id, review);
    }

    return rows.map((row) => {
      const display = displayByProduct.get(row.id);
      const review = reviewsByProduct.get(row.id);
      const reviewAverage = toNumber(review?.review_average ?? null) ?? 0;
      const reviewCount = Number(review?.review_count ?? 0);

      const displayImages = display ? imagesByVariant.get(display.id) ?? [] : [];
      const fallbackImages = imagesByProduct.get(row.id) ?? [];
      const imageUrls =
        displayImages.length > 0 ? displayImages : fallbackImages;
      const imageUrl = imageUrls[0] ?? null;

      const { category, subcategory } = categoryRefs(
        linksByProduct.get(row.id) ?? [],
      );
      const href = buildProductHref(
        row.slug,
        category,
        subcategory,
        display?.sku,
      );

      return {
        id: row.id,
        name: row.name,
        briefDescription: row.brief_description,
        imageUrl,
        imageUrls,
        reviews: {
          average: reviewAverage,
          count: Number.isFinite(reviewCount) ? reviewCount : 0,
        },
        href,
      };
    });
  } finally {
    conn.release();
  }
}
