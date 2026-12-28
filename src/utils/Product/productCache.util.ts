import type { RowDataPacket } from "mysql2";

import { getPool } from "../../lib/Database/main.db";
import {
  deleteCachedJson,
  deleteCachedJsonByPattern,
} from "../../lib/Redis/redisCache.util";
import { RedisKeyService } from "../../services/RedisKey.service";

const LOG_LABEL = "PRODUCT CACHE - INVALIDATE";

interface VariantIdRow extends RowDataPacket {
  id: string;
}

/**
 * Invalidates the cached public storefront payloads for one or more variants.
 *
 * Best-effort: a Redis outage is logged and never fails the caller's write.
 *
 * @param variantIds - Variant id or ids whose cached pages are stale
 */
export async function invalidateVariantCache(
  variantIds: string | string[],
): Promise<void> {
  const ids = [
    ...new Set(
      (Array.isArray(variantIds) ? variantIds : [variantIds]).filter(
        (id): id is string => typeof id === "string" && id.length > 0,
      ),
    ),
  ];
  if (ids.length === 0) return;

  const keys = ids.map((id) => RedisKeyService.productVariant(id).redis_key);
  await deleteCachedJson(keys, LOG_LABEL);
}

/**
 * Invalidates every cached public review page of one variant.
 *
 * Called when a review is submitted, approved, hidden or deleted so the
 * variant's review list and rating breakdown reload from the database.
 * Best-effort: a Redis outage never fails the review write.
 *
 * @param variantIds - Variant id or ids whose cached review pages are stale
 */
export async function invalidateVariantReviewsCache(
  variantIds: string | string[],
): Promise<void> {
  const ids = [
    ...new Set(
      (Array.isArray(variantIds) ? variantIds : [variantIds]).filter(
        (id): id is string => typeof id === "string" && id.length > 0,
      ),
    ),
  ];

  await Promise.all(
    ids.map((id) =>
      deleteCachedJsonByPattern(
        RedisKeyService.productReviewsPattern(id),
        LOG_LABEL,
      ),
    ),
  );
  // Reviews feed the catalogue counts/averages and the landing spotlight.
  if (ids.length > 0) {
    await invalidateCollectionsCatalogueCacheInternal();
    await invalidateLandingCacheInternal();
  }
}

/**
 * Invalidates every cached variant payload that belongs to a product.
 *
 * Product-level edits (name, options, images, status) and variant set changes
 * affect every variant page, and an extra id list catches variants that were
 * just deleted or are no longer returned by the lookup.
 *
 * @param productId - Product whose variant caches are stale
 * @param extraVariantIds - Additional ids to remove (for example a deleted row)
 */
export async function invalidateProductVariantsCache(
  productId: string,
  extraVariantIds: string[] = [],
): Promise<void> {
  let remainingIds: string[] = [];

  try {
    const pool = await getPool();
    const [rows] = await pool.query<VariantIdRow[]>(
      `SELECT id FROM product_variants WHERE product_id = ?`,
      [productId],
    );
    remainingIds = rows.map((row) => row.id);
  } catch (err) {
    console.warn(`[${LOG_LABEL}] Could not load product variants :`, err);
  }

  await invalidateVariantCache([...remainingIds, ...extraVariantIds]);
  // Request → chosen-variant mappings and the reviews endpoint's version
  // context depend on product/variant structure, names and status.
  await Promise.all([
    deleteCachedJsonByPattern(
      RedisKeyService.productVariantRefPattern(),
      LOG_LABEL,
    ),
    deleteCachedJsonByPattern(
      RedisKeyService.reviewVariantContextPattern(),
      LOG_LABEL,
    ),
  ]);
  // A product-level change moves its catalogue card and landing strip entry.
  await invalidateCollectionsCatalogueCacheInternal();
  await invalidateLandingCacheInternal();
}

/**
 * Invalidates a variant's cached public page plus the catalogue card and
 * landing strip that show its photos.
 *
 * Used by the product-studio media and linked-images writes. Distinct from
 * `invalidateVariantCache` because shopper-side wishlist toggles also refresh
 * a variant page but never change the catalogue or landing page.
 *
 * @param variantIds - Variant id or ids whose photos changed
 */
export async function invalidateVariantMediaCache(
  variantIds: string | string[],
): Promise<void> {
  await invalidateVariantCache(variantIds);
  await invalidateCollectionsCatalogueCacheInternal();
  await invalidateLandingCacheInternal();
}

/**
 * Invalidates the cached landing-page payloads (slider strip, promo bar,
 * completed-orders counter, spotlight reviews).
 *
 * Called from the writes that change any of them: product-studio edits,
 * review submit/hide/delete, `global_values` edits and an order marked
 * delivered. The keys are singletons, so this is one delete of four keys.
 * Best-effort, like every invalidation here.
 */
export async function invalidateLandingCache(): Promise<void> {
  await invalidateLandingCacheInternal();
}

async function invalidateLandingCacheInternal(): Promise<void> {
  await deleteCachedJson(
    [
      RedisKeyService.landingSliderHeroProducts().redis_key,
      RedisKeyService.landingPromoAnnouncementBar().redis_key,
      RedisKeyService.landingTotalOrdersCompleted().redis_key,
      RedisKeyService.landingReviewsHeroRandom().redis_key,
    ],
    LOG_LABEL,
  );
}

/**
 * Invalidates the cached raw rows behind `loadCollectionsCatalogue()`.
 *
 * Called from every write that changes a card, the category tree or the
 * price bounds: product/variant/media/category/tag edits. Best-effort.
 */
export async function invalidateCollectionsCatalogueCache(): Promise<void> {
  await Promise.all([
    invalidateCollectionsCatalogueCacheInternal(),
    // Category, tag and option writes can change which variant a product
    // request resolves to, so refresh the request → variant mappings too.
    deleteCachedJsonByPattern(
      RedisKeyService.productVariantRefPattern(),
      LOG_LABEL,
    ),
  ]);
}

async function invalidateCollectionsCatalogueCacheInternal(): Promise<void> {
  // Catalogue rows and catalogue SEO cards derive from the same products,
  // variants, categories and media, so they invalidate together.
  await Promise.all([
    deleteCachedJson(
      RedisKeyService.collectionsCatalogueRows().redis_key,
      LOG_LABEL,
    ),
    deleteCachedJsonByPattern(
      RedisKeyService.seoCategoryPattern(),
      LOG_LABEL,
    ),
    deleteCachedJsonByPattern(
      RedisKeyService.seoProductPattern(),
      LOG_LABEL,
    ),
  ]);
}
