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
}
