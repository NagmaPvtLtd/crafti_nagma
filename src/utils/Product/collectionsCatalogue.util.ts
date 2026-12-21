import { toNumber } from "../Formator/toNumber.util";
import type { RowDataPacket } from "mysql2";

import { getPool } from "../../lib/Database/main.db";
import {
  readCachedJson,
  writeCachedJson,
} from "../../lib/Redis/redisCache.util";
import { RedisKeyService } from "../../services/RedisKey.service";
import { buildProductHref } from "./productHref.util";
import { getCategoryPath, getSubCategoryPath } from "../Url/url.util";
import type {
  CollectionCategory,
  CollectionCategoryRef,
  CollectionProduct,
  CollectionsResponse,
} from "../../types/Collection.types";

/* -------------------------------------------------------------------------- */
/*  Row types — must extend RowDataPacket for mysql2's generic query()        */
/* -------------------------------------------------------------------------- */

interface ProductRow extends RowDataPacket {
  id: string;
  code: string;
  name: string;
  slug: string;
  brief_description: string | null;
  is_featured: number | boolean;
  orders_count: number | string;
  display_price: number | string | null;
  display_compare_at: number | string | null;
  total_stock: number | string | null;
  variant_image: string | null;
  review_count: number | string;
  review_average: number | string | null;
}

interface CategoryRow extends RowDataPacket {
  id: string;
  name: string;
  slug: string;
  parent_id: string | null;
  product_count: number | string;
  total_product_count: number | string;
  thumbnail_url: string | null;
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

interface TagMatchRow extends RowDataPacket {
  product_id: string;
  name: string;
}

interface RangeRow extends RowDataPacket {
  min_price: number | string | null;
  max_price: number | string | null;
}

/**
 * One active variant of a listed product, ranked so the plainest pack
 * ("Only 1") comes first — the same version the product page opens on.
 */
interface DisplayVariantRow extends RowDataPacket {
  product_id: string;
  id: string;
  sku: string;
  price: number | string;
  compare_at_price: number | string | null;
  is_featured: number | boolean;
}

interface VariantImageRow extends RowDataPacket {
  product_id: string;
  entity_id: string;
  url: string;
}

/* -------------------------------------------------------------------------- */
/*  SQL                                                                      */
/* -------------------------------------------------------------------------- */

/**
 * The card/listing data comes from ONE variant — the featured variant when the
 * product has one, otherwise the first variant. Its price, compare-at price and
 * first photo are what the storefront shows, per the collection brief.
 */
/**
 * SQL twin of `isCompleteVariant`: a variant is sellable only when it fills
 * exactly one ACTIVE value of every ACTIVE option of its product. Rows that
 * predate an option change (for example the old colour-only variant of a product
 * that now also asks for a size) stay in the database for their order history
 * until the manager regenerates, and must never be quoted, illustrated or
 * linked on the storefront. `variant` is the outer alias of product_variants.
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

/* A product only belongs on the storefront when at least one of its variants
   is active AND still matches the option set — a product whose every variant
   is inactive, or outdated by a new option, has no price and no stock to show,
   so it must not render at all. */
const ACTIVE_VARIANT_EXISTS = `
  EXISTS (SELECT 1 FROM product_variants v
           WHERE v.product_id = p.id AND v.status = 'active'
             AND ${COMPLETE_VARIANT("v")})`;

const PRODUCT_SELECT = `
  SELECT p.id, p.code, p.name, p.slug, p.brief_description,
         p.is_featured, p.orders_count,
         (SELECT v.price FROM product_variants v
           WHERE v.product_id = p.id AND v.status = 'active'
             AND ${COMPLETE_VARIANT("v")}
           ORDER BY v.is_featured DESC, v.created_at ASC, v.id ASC
           LIMIT 1)                                                   AS display_price,
         (SELECT v.compare_at_price FROM product_variants v
           WHERE v.product_id = p.id AND v.status = 'active'
             AND ${COMPLETE_VARIANT("v")}
           ORDER BY v.is_featured DESC, v.created_at ASC, v.id ASC
           LIMIT 1)                                                   AS display_compare_at,
         (SELECT COALESCE(SUM(v.stock), 0) FROM product_variants v
           WHERE v.product_id = p.id AND v.status = 'active'
             AND v.hide_stock = 0
             AND NOT EXISTS (SELECT 1 FROM product_variant_stock_syncs ss
                              WHERE ss.variant_id = v.id)
             AND ${COMPLETE_VARIANT("v")})                            AS total_stock,
         (SELECT f.url FROM imagekit_files f
            JOIN product_variants v ON v.id = f.entity_id
           WHERE f.entity_type = 'product_variant'
             AND f.file_purpose = 'product_variant_image'
             AND v.product_id = p.id
             AND ${COMPLETE_VARIANT("v")}
           ORDER BY v.is_featured DESC, f.sort_order ASC, f.created_at ASC,
                    f.id ASC
           LIMIT 1)                                                   AS variant_image,
         (SELECT COUNT(*) FROM product_reviews r
           WHERE r.product_id = p.id AND r.is_hidden = 0)           AS review_count,
         (SELECT ROUND(AVG(r.rating), 2) FROM product_reviews r
           WHERE r.product_id = p.id AND r.is_hidden = 0)           AS review_average
    FROM products p
   WHERE p.status = 'active'
     AND ${ACTIVE_VARIANT_EXISTS}
   ORDER BY p.name ASC`;

/*
 * The card shows one version's price, compare-at price, photo and SKU in its
 * URL, so that must be the version the product page opens on. Priority: the
 * featured variant first, otherwise the first active variant (oldest first).
 */
const DISPLAY_VARIANT_SELECT = `
  SELECT v.product_id, v.id, v.sku, v.price, v.compare_at_price, v.is_featured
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

/* A root's storefront total counts every distinct product reachable through
   the root itself OR any of its subcategories, so a product linked to both
   (a common setup) is counted once — its listing also shows it once. */
const CATEGORY_SELECT = `
  SELECT c.id, c.name, c.slug, c.parent_id,
         (SELECT COUNT(DISTINCT pc.product_id)
            FROM product_categories pc
            JOIN products p ON p.id = pc.product_id AND p.status = 'active'
           WHERE pc.category_id = c.id
             AND ${ACTIVE_VARIANT_EXISTS})                           AS product_count,
         (SELECT COUNT(DISTINCT pc.product_id)
            FROM product_categories pc
            JOIN products p ON p.id = pc.product_id AND p.status = 'active'
           WHERE (pc.category_id = c.id
                  OR pc.category_id IN (
                       SELECT child.id FROM categories child
                        WHERE child.parent_id = c.id
                     ))
             AND ${ACTIVE_VARIANT_EXISTS})                           AS total_product_count,
         (SELECT f.url
            FROM product_categories pc2
            JOIN products p2 ON p2.id = pc2.product_id AND p2.status = 'active'
            JOIN product_variants v2 ON v2.product_id = p2.id
            JOIN imagekit_files f ON f.entity_id = v2.id
             AND f.entity_type = 'product_variant'
             AND f.file_purpose = 'product_variant_image'
           WHERE (pc2.category_id = c.id
                  OR pc2.category_id IN (
                       SELECT child.id FROM categories child
                        WHERE child.parent_id = c.id
                     ))
             AND v2.status = 'active'
             AND ${COMPLETE_VARIANT("v2")}
           ORDER BY p2.is_featured DESC, v2.is_featured DESC,
                    f.sort_order ASC, f.created_at ASC, f.id ASC
           LIMIT 1)                                                  AS thumbnail_url
    FROM categories c
   ORDER BY c.name ASC`;

const PRODUCT_CATEGORY_SELECT = `
  SELECT pc.product_id,
         c.id, c.name, c.slug, c.parent_id,
         par.name AS parent_name, par.slug AS parent_slug
    FROM product_categories pc
    JOIN categories c ON c.id = pc.category_id
    LEFT JOIN categories par ON par.id = c.parent_id
    JOIN products p ON p.id = pc.product_id AND p.status = 'active'
   ORDER BY c.name ASC`;

/*
 * Every tag of every listed product (base + variant), so the cached rows can
 * serve any search term — the relevance scoring filters in memory per request.
 */
const TAG_SELECT = `
  SELECT DISTINCT ptm.product_id, t.name
    FROM product_tag_mappings ptm
    JOIN global_tags t ON t.id = ptm.tag_id
  UNION
  SELECT DISTINCT v.product_id, t.name
    FROM product_variant_tag_mappings pvtm
    JOIN global_tags t   ON t.id = pvtm.tag_id
    JOIN product_variants v ON v.id = pvtm.variant_id`;

const CATALOGUE_ROWS_LOG_LABEL = "PUBLIC COLLECTIONS - CACHE";

/**
 * The raw, unfiltered catalogue rows cached in Redis under one key.
 */
type CollectionsCatalogueRows = {
  productRows: ProductRow[];
  categoryRows: CategoryRow[];
  linkRows: ProductCategoryRow[];
  rangeRows: RangeRow[];
  displayRows: DisplayVariantRow[];
  variantImageRows: VariantImageRow[];
  tagRows: TagMatchRow[];
};

async function loadCollectionsCatalogueRowsFromDb(): Promise<CollectionsCatalogueRows> {
  const pool = await getPool();
  const conn = await pool.getConnection();
  try {
    const [productRows] = await conn.query<ProductRow[]>(PRODUCT_SELECT);
    const [categoryRows] = await conn.query<CategoryRow[]>(CATEGORY_SELECT);
    const [linkRows] = await conn.query<ProductCategoryRow[]>(
      PRODUCT_CATEGORY_SELECT,
    );
    const [rangeRows] = await conn.query<RangeRow[]>(PRICE_RANGE_SELECT);

    const productIds = productRows.map((row) => row.id);
    const [displayRows] = productIds.length
      ? await conn.query<DisplayVariantRow[]>(DISPLAY_VARIANT_SELECT, [
          productIds,
        ])
      : [[] as DisplayVariantRow[], []];
    const [variantImageRows] = productIds.length
      ? await conn.query<VariantImageRow[]>(VARIANT_IMAGE_SELECT, [productIds])
      : [[] as VariantImageRow[], []];
    const [tagRows] = await conn.query<TagMatchRow[]>(TAG_SELECT);

    return {
      productRows,
      categoryRows,
      linkRows,
      rangeRows,
      displayRows,
      variantImageRows,
      tagRows,
    };
  } finally {
    conn.release();
  }
}

/**
 * Loads the raw catalogue rows, serving the shared Redis entry when present.
 * Best-effort: a Redis failure falls back to the database (see
 * `readCachedJson`/`writeCachedJson`). The 24-hour TTL is only a safety net;
 * product/category/tag/media/review writes delete the key.
 */
async function loadCollectionsCatalogueRows(): Promise<CollectionsCatalogueRows> {
  const { redis_key, redis_ttl } = RedisKeyService.collectionsCatalogueRows();
  const cached = await readCachedJson<CollectionsCatalogueRows>(
    redis_key,
    CATALOGUE_ROWS_LOG_LABEL,
  );
  if (cached) return cached;

  const rows = await loadCollectionsCatalogueRowsFromDb();
  await writeCachedJson(redis_key, redis_ttl, rows, CATALOGUE_ROWS_LOG_LABEL);
  return rows;
}

const PRICE_RANGE_SELECT = `
  SELECT MIN(v.price) AS min_price, MAX(v.price) AS max_price
    FROM product_variants v
    JOIN products p ON p.id = v.product_id AND p.status = 'active'
   WHERE v.status = 'active'
     AND ${COMPLETE_VARIANT("v")}`;

/* -------------------------------------------------------------------------- */
/*  Helpers                                                                  */
/* -------------------------------------------------------------------------- */

const ALL_SEGMENT = "all";

function categoryHref(slug: string): string {
  return getCategoryPath(slug);
}

function subcategoryHref(rootSlug: string, subSlug: string): string {
  return getSubCategoryPath(rootSlug, subSlug);
}

/**
 * Relevance score for a search term. Ranking is deliberately strict so a weak
 * tag match can never outrank an exact product name:
 *
 *   100 exact name · 80 name prefix · 60 name contains
 *    50 exact tag  · 40 tag contains  · 30 slug/code · 20 description
 */
function relevance(
  product: CollectionProduct,
  tagNames: string[],
  term: string,
): number {
  const name = product.name.toLowerCase();
  if (name === term) return 100;
  if (name.startsWith(term)) return 80;
  if (name.includes(term)) return 60;

  const tags = tagNames.map((tag) => tag.toLowerCase());
  if (tags.some((tag) => tag === term)) return 50;
  if (tags.some((tag) => tag.includes(term))) return 40;

  if (
    product.slug.toLowerCase().includes(term) ||
    product.code.toLowerCase().includes(term)
  ) {
    return 30;
  }

  const brief = (product.briefDescription ?? "").toLowerCase();
  if (brief.includes(term)) return 20;
  return 0;
}

/**
 * Returns the public storefront catalogue: featured picks, the category tree and
 * every active product, optionally scoped, searched and price-filtered.
 *
 * @async
 * @function GET
 * @description Public route with no auth check. Every active product is read with
 *              one variant's commercial data — the featured variant first, otherwise
 *              the first variant — for the displayed price, compare-at price and
 *              cover photo, plus its combined approved-review count and average and
 *              its active-variant total stock — variants whose stock the manager hid
 *              (`hide_stock = 1`) are left out, so a product whose every visible
 *              variant is hidden reads as sold out. `?category=` / `?subcategory=` narrow
 *              the scope (a missing or `all` segment means no scoping), `?search=`
 *              (or `?q=`) matches name, slug, code, brief description, base-product
 *              tags and variant-specific tags with a strict relevance ranking, and
 *              `?minPrice=` / `?maxPrice=` keep a product when any of its variant
 *              prices lands inside the range. Each
 *              product gets a `/collections/<root>/<sub>/<code>` href and each root
 *              category gets a thumbnail from a product inside it.
 *
 * @param {NextRequest} req - The incoming HTTP request
 *
 * @query {string} [category] - Root category slug (lowercased); `all` or empty means no scoping
 * @query {string} [subcategory] - Subcategory slug (lowercased); takes precedence over `category`
 * @query {string} [search] - Search term (trimmed, max 120 chars); matched against names, slugs, codes, descriptions and tags
 * @query {string} [q] - Alias for `search`, used when `search` is absent
 * @query {number} [minPrice] - Lowest variant price a product may have, inclusive (ignored when not a positive number)
 * @query {number} [maxPrice] - Highest variant price a product may have, inclusive (ignored when not a positive number)
 *
 * @returns {Promise<NextResponse>} JSON response with:
 *   - ok: `true`
 *   - featured: up to 8 featured products (empty when a scope is applied)
 *   - categories: the root category tree with `productCount`, `totalProductCount`, `thumbnailUrl`, `subcategories` and `href`
 *   - products: the scoped / searched / price-filtered list, each with `id`, `code`, `name`, `slug`, `briefDescription`, `isFeatured`, `imageUrl`, `imageUrls` (every photo of the display variant, used by the hover gallery), `priceFrom`, `priceTo`, `compareAtPrice`, `totalStock`, `reviews { average, count }`, `category`, `subcategory` and `href`
 *   - totalProducts: number of active products before scoping, search or price filters
 *   - priceRange: `{ min, max }` bounds of active variant prices across the whole catalogue
 *   - filterRange: `{ min, max }` lowest variant price and highest variant price among the
 *     matched products (each product's `priceFrom` … `priceTo`) BEFORE
 *     `minPrice` / `maxPrice`, so a slider can keep a stable range while it narrows the
 *     results; `null` when nothing matched
 *   - query: the search term that was served, or `null`
 *   - scope: `{ type, name, slug, found }` for a scoped request, otherwise `null`
 *
 * @throws {500} "Could not load the collections" - Database failure
 *
 * @description Workflow:
 *   1. Read and lowercase `category` and `subcategory`; read `search` (or `q`, max 120 chars) and the numeric `minPrice` / `maxPrice`
 *   2. Initialize the database pool and take a connection
 *   3. Select every active product with the featured/first variant's price and compare-at price, the total stock of active variants whose stock is not hidden, cover photo and review count/average
 *   4. Select categories with their active product counts and a thumbnail from a product inside each category
 *   5. Select product-category links joined to category and parent names
 *   6. Select the catalogue-wide active variant price bounds
 *   7. Group the links by product and map each product (preferring a subcategory link, falling back to a root link), building each `href` with `buildProductHref()`
 *   8. When searching, load the matching tag names per product from both mapping tables
 *   9. Apply the scope: subcategory match first, otherwise root category match, building `scope` with its `found` flag
 *   10. When searching, score each product (exact name 100, name prefix 80, name contains 60, exact tag 50, tag contains 40, slug/code 30, description 20), drop zero scores and sort by score
 *   11. Measure the matched variant-price bounds (`filterRange`), then keep every product whose variant-price range overlaps `minPrice` / `maxPrice`
 *   12. Build the category tree with per-root and total product counts and subcategory hrefs
 *   13. Return 200 response with featured, categories, products, totalProducts, priceRange, filterRange, query and scope
 *   14. Release the connection in `finally`
 */
/**
 * Lowest and highest price the matched products can be bought at — `null` when
 * the list is empty.
 *
 * The top comes from `priceTo` (the product's dearest variant), not from the
 * cheapest version of the dearest product: a rose bouquet with ₹299 / ₹499 / ₹799
 * packs must push the slider to ₹799, not to ₹299.
 */
function priceBoundsOf(
  products: CollectionProduct[],
): { min: number; max: number } | null {
  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;

  for (const product of products) {
    const low = product.priceFrom;
    if (low === null) continue;
    const high = product.priceTo ?? low;
    if (low < min) min = low;
    if (high > max) max = high;
  }

  return Number.isFinite(min) ? { min, max } : null;
}

export type CollectionsQuery = {
  category?: string;
  subcategory?: string;
  search?: string;
  minPrice?: number | null;
  maxPrice?: number | null;
};

export async function loadCollectionsCatalogue(
  query: CollectionsQuery = {},
): Promise<CollectionsResponse> {
  const categorySlug = (query.category ?? "").trim().toLowerCase();
  const subcategorySlug = (query.subcategory ?? "").trim().toLowerCase();
  const search = (query.search ?? "").trim().slice(0, 120);
  const minPriceRaw = Number(query.minPrice ?? "");
  const maxPriceRaw = Number(query.maxPrice ?? "");
  const minPrice =
    Number.isFinite(minPriceRaw) && minPriceRaw > 0 ? minPriceRaw : null;
  const maxPrice =
    Number.isFinite(maxPriceRaw) && maxPriceRaw > 0 ? maxPriceRaw : null;

  {
    const {
      productRows,
      categoryRows,
      linkRows,
      rangeRows,
      displayRows,
      variantImageRows,
      tagRows: allTagRows,
    } = await loadCollectionsCatalogueRows();

    /* The query already orders each product's variants plainest-first, so the
       first row seen for a product is the version its page opens on. */
    const displayByProduct = new Map<string, DisplayVariantRow>();
    const priceRangeByProduct = new Map<string, { min: number; max: number }>();
    for (const variant of displayRows) {
      if (!displayByProduct.has(variant.product_id)) {
        displayByProduct.set(variant.product_id, variant);
      }
      const price = toNumber(variant.price);
      if (price === null) continue;
      const seen = priceRangeByProduct.get(variant.product_id);
      priceRangeByProduct.set(variant.product_id, {
        min: seen === undefined ? price : Math.min(seen.min, price),
        max: seen === undefined ? price : Math.max(seen.max, price),
      });
    }

    /* The card's photos follow the same version, so it never shows one pack
       while quoting another pack's price. */
    const imagesByVariant = new Map<string, string[]>();
    const imagesByProduct = new Map<string, string[]>();
    const addImage = (map: Map<string, string[]>, key: string, url: string) => {
      const list = map.get(key) ?? [];
      if (!list.includes(url)) {
        list.push(url);
        map.set(key, list);
      }
    };
    for (const image of variantImageRows) {
      addImage(imagesByVariant, image.entity_id, image.url);
      addImage(imagesByProduct, image.product_id, image.url);
    }

    /* product id → its category links */
    const linksByProduct = new Map<string, ProductCategoryRow[]>();
    for (const link of linkRows) {
      const list = linksByProduct.get(link.product_id) ?? [];
      list.push(link);
      linksByProduct.set(link.product_id, list);
    }

    const products: CollectionProduct[] = productRows.map((row) => {
      const links = linksByProduct.get(row.id) ?? [];
      const subLink = links.find((link) => link.parent_id !== null) ?? null;
      const rootLink = links.find((link) => link.parent_id === null) ?? null;

      let category: CollectionCategoryRef | null = null;
      let subcategory: CollectionCategoryRef | null = null;

      if (subLink) {
        subcategory = {
          id: subLink.id,
          name: subLink.name,
          slug: subLink.slug,
        };
        category = {
          id: subLink.parent_id ?? "",
          name: subLink.parent_name ?? "",
          slug: subLink.parent_slug ?? "",
        };
      } else if (rootLink) {
        category = {
          id: rootLink.id,
          name: rootLink.name,
          slug: rootLink.slug,
        };
      }

      const display = displayByProduct.get(row.id);
      /* The plainest pack's price, falling back to the vault's old pick only
       when no active variant survived the join. */
      const displayPrice =
        toNumber(display?.price ?? null) ?? toNumber(row.display_price);
      const range = priceRangeByProduct.get(row.id);
      const priceFrom =
        range && displayPrice !== null
          ? Math.min(range.min, displayPrice)
          : (range?.min ?? displayPrice);
      const priceTo =
        range && displayPrice !== null
          ? Math.max(range.max, displayPrice)
          : (range?.max ?? displayPrice);
      const displayImages = display
        ? (imagesByVariant.get(display.id) ?? [])
        : [];
      const fallbackImages = imagesByProduct.get(row.id) ?? [];
      const imageUrls =
        displayImages.length > 0
          ? displayImages
          : fallbackImages.length > 0
            ? fallbackImages
            : row.variant_image
              ? [row.variant_image]
              : [];
      const imageUrl = imageUrls[0] ?? null;
      /* The URL names the display variant (featured, else first active), so the
         base product code never reaches the public page. */
      const href = buildProductHref(
        row.slug,
        category,
        subcategory,
        display?.sku,
      );

      return {
        id: row.id,
        code: row.code,
        name: row.name,
        slug: row.slug,
        briefDescription: row.brief_description,
        isFeatured: Boolean(row.is_featured),
        imageUrl,
        imageUrls,
        priceFrom,
        priceTo,
        compareAtPrice:
          toNumber(display?.compare_at_price ?? null) ??
          toNumber(row.display_compare_at),
        totalStock: Number(row.total_stock ?? 0),
        reviews: {
          average: Number(row.review_average ?? 0),
          count: Number(row.review_count ?? 0),
        },
        category,
        subcategory,
        href,
      };
    });

    /* ---------------- tags (in-memory filter over the cached rows) ------ */
    const tagNamesByProduct = new Map<string, string[]>();
    const term = search.toLowerCase();

    if (term) {
      const needle = term;
      for (const row of allTagRows) {
        if (!row.name.toLowerCase().includes(needle)) continue;
        const list = tagNamesByProduct.get(row.product_id) ?? [];
        list.push(row.name);
        tagNamesByProduct.set(row.product_id, list);
      }
    }

    /* ---------------- scope ---------------- */
    const requestedSub = subcategorySlug && subcategorySlug !== ALL_SEGMENT;
    const requestedCat = categorySlug && categorySlug !== ALL_SEGMENT;

    let scoped = products;
    let scope: CollectionsResponse["scope"] = null;

    if (requestedSub || requestedCat) {
      const match = categoryRows.find((row) =>
        requestedSub
          ? row.slug.toLowerCase() === subcategorySlug
          : row.slug.toLowerCase() === categorySlug,
      );
      scoped = products.filter((product) =>
        requestedSub
          ? product.subcategory?.slug.toLowerCase() === subcategorySlug
          : product.category?.slug.toLowerCase() === categorySlug,
      );
      scope = {
        type: requestedSub ? "subcategory" : "category",
        name: match?.name ?? (requestedSub ? subcategorySlug : categorySlug),
        slug: requestedSub ? subcategorySlug : categorySlug,
        found: Boolean(match),
      };
    }

    /* ---------------- search ---------------- */
    if (term) {
      scoped = scoped
        .map((product) => ({
          product,
          score: relevance(
            product,
            tagNamesByProduct.get(product.id) ?? [],
            term,
          ),
        }))
        .filter((entry) => entry.score > 0)
        .sort((a, b) => b.score - a.score)
        .map((entry) => entry.product);
    }

    /* ---------------- price filter ---------------- */
    /*
     * Measured AFTER the scope and search but BEFORE the filter, so the slider
     * keeps every price those results can show even while the shopper narrows
     * the range — otherwise it would shrink under the thumb and could never be
     * widened again.
     */
    const filterRange = priceBoundsOf(scoped);

    if (minPrice !== null || maxPrice !== null) {
      /* A product answers the range when any of its versions lands inside it, so
         the bouquet quoted ₹299 – ₹799 still matches a ₹500 – ₹799 search. */
      scoped = scoped.filter((product) => {
        const low = product.priceFrom;
        if (low === null) return false;
        const high = product.priceTo ?? low;
        if (minPrice !== null && high < minPrice) return false;
        if (maxPrice !== null && low > maxPrice) return false;
        return true;
      });
    }

    /* ---------------- category tree ---------------- */
    const roots = categoryRows.filter((row) => row.parent_id === null);
    const categories: CollectionCategory[] = roots.map((root) => {
      const children = categoryRows
        .filter((row) => row.parent_id === root.id)
        .map((child) => ({
          id: child.id,
          name: child.name,
          slug: child.slug,
          productCount: Number(child.product_count ?? 0),
          href: subcategoryHref(root.slug, child.slug),
        }));

      const own = Number(root.product_count ?? 0);
      /* Counted by the database across the root and its subcategories in one
         DISTINCT, so a product linked to both is counted once. */
      const total = Number(root.total_product_count ?? own);

      return {
        id: root.id,
        name: root.name,
        slug: root.slug,
        productCount: own,
        totalProductCount: total,
        thumbnailUrl: root.thumbnail_url ?? null,
        subcategories: children,
        href: categoryHref(root.slug),
      };
    });

    const isScoped = Boolean(requestedSub || requestedCat);
    const minCatalogue = toNumber(rangeRows[0]?.min_price) ?? 0;
    const maxCatalogue = toNumber(rangeRows[0]?.max_price) ?? 0;

    const payload: CollectionsResponse = {
      ok: true,
      featured: isScoped
        ? []
        : products.filter((product) => product.isFeatured).slice(0, 8),
      categories,
      products: scoped,
      totalProducts: products.length,
      priceRange: {
        min: Math.floor(minCatalogue),
        max: Math.ceil(maxCatalogue),
      },
      filterRange: filterRange
        ? { min: Math.floor(filterRange.min), max: Math.ceil(filterRange.max) }
        : null,
      query: term ? search : null,
      scope,
    };

    return payload;
  }
}
