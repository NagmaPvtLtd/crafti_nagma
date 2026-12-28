import { NextRequest, NextResponse } from "next/server";
import type { RowDataPacket } from "mysql2/promise";
import { publicReviewsQuerySchema } from "../../../../utils/zod/review.schemas.zod";
import { invalidInput } from "../../../../utils/Api/apiResponse.util";
import { getPool } from "../../../../lib/Database/main.db";
import {
  fetchReviewPhotos,
  fetchUserAvatars,
  fetchVariantReviewSummary,
} from "../../../../utils/Review/review.util";
import {
  PublicReview,
  PublicReviewsResponse,
} from "../../../../types/Review/review.types";
import { requireAuth } from "../../../../utils/Auth/Auth.requireRole.util";
import {
  readCachedJson,
  writeCachedJson,
} from "../../../../lib/Redis/redisCache.util";
import { RedisKeyService } from "../../../../services/RedisKey.service";

const LOG_LABEL = "PUBLIC REVIEWS - LIST";

/** Shared, shopper-independent part of the review response that is cached. */
type CachedPublicReviews = Omit<PublicReviewsResponse, "viewer">;

/* -------------------------------------------------------------------------- */
/* Row shapes */
/* -------------------------------------------------------------------------- */

type CachedVariantContext = {
  id: string;
  sku: string;
  name: string | null;
  variant_status: string;
  product_id: string;
  product_code: string;
  product_name: string;
  product_slug: string;
  product_status: string;
};

interface VariantContextRow extends RowDataPacket, CachedVariantContext {}

interface ReviewListRow extends RowDataPacket {
  id: string;
  rating: number | string;
  title: string | null;
  comment: string | null;
  reviewer_name: string;
  user_id: string | null;
  created_at: string;
}

interface CountRow extends RowDataPacket {
  total: number | string;
}

interface OwnReviewRow extends RowDataPacket {
  is_hidden: number | boolean;
}

/* -------------------------------------------------------------------------- */
/* GET /api/public/reviews */
/* -------------------------------------------------------------------------- */

/**
 * Returns one version's approved reviews, paged, with its rating summary.
 *
 * @async
 * @function GET
 * @description The storefront section under a version: only `is_hidden = 0` rows leave the
 *              building, newest first, and the 5-to-1 breakdown covers those same approved
 *              rows. The answer is version-scoped, not product-scoped, and a version id or its
 *              SKU are both accepted so an old link keeps working. Reviews outlive a disabled
 *              version, so a disabled version still lists its reviews. No auth is required — a
 *              signed-out request is the normal case and simply reports `signedIn: false`; when
 *              a session exists the response also says whether the shopper already reviewed the
 *              version and whether that review still waits for an admin. The shared payload
 *              (`variant`, `summary`, `reviews`, `pagination`) is cached in Redis per variant,
 *              page and limit for 24 hours, along with the version/product context resolved
 *              from the id or SKU; the per-shopper `viewer` state is never cached and is
 *              loaded fresh on every request. No database writes, no transaction; the review
 *              caches are invalidated when a review is submitted, approved, hidden or deleted,
 *              and the context cache is cleared when product or variant rows change.
 *
 * @param {NextRequest} req - The incoming HTTP request with query parameters
 *
 * @query {string} variantId - Version id or SKU (2-100 chars); the legacy `sku` parameter is
 *                accepted for the same value and one of the two is required
 * @query {number} [page] - Reviews page to return (1-10000, default: 1)
 * @query {number} [limit] - Reviews per page (1-50, default: 10)
 *
 * @returns {Promise<NextResponse>} JSON response with:
 *   - ok: always `true`
 *   - variant: `id`, `sku`, `name`, `productId`, `productCode`, `productName`, `productSlug`
 *   - summary: `average`, `count` and the 5-to-1 `breakdown`, approved reviews only
 *   - reviews: newest first, each with `id`, `rating`, `title`, `comment`, `reviewerName`,
 *     `reviewerImage`, `photo` and `createdAt`
 *   - pagination: `page`, `limit`, `total` approved reviews and `totalPages`
 *   - viewer: `signedIn`, `hasReview` and `reviewPending`
 *
 * @throws {400} Validation error - no version reference sent, or `page`/`limit` out of range
 * @throws {404} Version not found - no version matches the id or SKU
 * @throws {404} Product not found - the version's product is `inactive`
 * @throws {500} Could not load the reviews - a database query failed (a Redis failure falls
 *               back to the database)
 *
 * @description Workflow:
 *   1. Initialize server and database connection
 *   2. Read `variantId`, falling back to the legacy `sku`, plus `page` and `limit`
 *   3. Validate them with `publicReviewsQuerySchema` and answer `400` when no reference is sent
 *   4. Read the cached version/product context for the reference; on a miss, load the version
 *      by id or SKU with its product status and cache it when the product is active
 *   5. Return `404 Version not found` when nothing matches
 *   6. Return `404 Product not found` when the version's product is `inactive`
 *   7. Read the cached shared payload (`variant`, `summary`, `reviews`, `pagination`) from
 *      Redis for this variant + page + limit
 *   8. On a miss: read the approved reviews (`is_hidden = 0`), count them, and in parallel read
 *      the rating summary, review photos and reviewer avatars; map the rows to reviews
 *   9. Write the shared payload to Redis (24 hours), leaving the per-shopper viewer state
 *      out of the cache
 *   10. Call the auth guard without failing the request; when signed in, load the shopper's
 *       review of this version to fill `hasReview` and `reviewPending` — always fresh
 *   11. Return `200` with the shared payload plus viewer state, marked `Cache-Control: no-store`
 */
export async function GET(req: NextRequest) {
  const url = new URL(req.url);
  const variantRef =
    url.searchParams.get("variantId") ?? url.searchParams.get("sku") ?? "";

  const parsed = publicReviewsQuerySchema.safeParse({
    variantId: variantRef || undefined,
    sku: variantRef || undefined,
    page: url.searchParams.get("page") ?? undefined,
    limit: url.searchParams.get("limit") ?? undefined,
  });
  if (!parsed.success || !variantRef) {
    return invalidInput(
      parsed.success
        ? { variantId: ["variantId is required"] }
        : parsed.error.flatten().fieldErrors,
    );
  }

  const { page, limit } = parsed.data;

  const pool = await getPool();

  try {
    /* Version ids and SKUs are both accepted, so an old link keeps working.
       The resolved context is shared by every shopper and cached in Redis. */
    const contextCacheKey = RedisKeyService.reviewVariantContext(variantRef);
    let variant = await readCachedJson<CachedVariantContext>(
      contextCacheKey.redis_key,
      LOG_LABEL,
    );

    if (!variant) {
      const [variantRows] = await pool.query<VariantContextRow[]>(
        `SELECT v.id, v.sku, v.name, v.status AS variant_status,
          p.id AS product_id, p.code AS product_code,
          p.name AS product_name, p.slug AS product_slug,
          p.status AS product_status
          FROM product_variants v
          JOIN products p ON p.id = v.product_id
          WHERE v.id = ? OR v.sku = ?
          LIMIT 1`,
        [variantRef, variantRef],
      );

      const row = variantRows[0];
      if (!row) {
        return NextResponse.json(
          { error: "Version not found" },
          { status: 404 },
        );
      }
      if (row.product_status === "inactive") {
        return NextResponse.json(
          { error: "Product not found" },
          { status: 404 },
        );
      }

      variant = row;
      await writeCachedJson(
        contextCacheKey.redis_key,
        contextCacheKey.redis_ttl,
        variant,
        LOG_LABEL,
      );
    }

    if (variant.product_status === "inactive") {
      return NextResponse.json({ error: "Product not found" }, { status: 404 });
    }

    /* Reviews outlive a disabled version: the page keeps them, it just stops
offering the form (see the submit route). */

    const cacheKey = RedisKeyService.productReviews(variant.id, page, limit);
    const cached = await readCachedJson<CachedPublicReviews>(
      cacheKey.redis_key,
      LOG_LABEL,
    );

    let shared: CachedPublicReviews;

    if (cached) {
      shared = cached;
    } else {
      const offset = (page - 1) * limit;

      const [reviewRows] = await pool.query<ReviewListRow[]>(
        `SELECT r.id, r.rating, r.title, r.comment, r.reviewer_name,
          r.user_id, r.created_at
          FROM product_reviews r
          WHERE r.variant_id = ? AND r.is_hidden = 0
          ORDER BY r.created_at DESC, r.id DESC
          LIMIT ? OFFSET ?`,
        [variant.id, limit, offset],
      );

      const [countRows] = await pool.query<CountRow[]>(
        `SELECT COUNT(*) AS total
          FROM product_reviews
          WHERE variant_id = ? AND is_hidden = 0`,
        [variant.id],
      );

      const total = Number(countRows[0]?.total ?? 0);

      const [summary, photos, avatars] = await Promise.all([
        fetchVariantReviewSummary(pool, variant.id, false),
        fetchReviewPhotos(
          pool,
          reviewRows.map((row) => row.id),
        ),
        fetchUserAvatars(
          pool,
          reviewRows.map((row) => row.user_id),
        ),
      ]);

      const reviews: PublicReview[] = reviewRows.map((row) => ({
        id: row.id,
        rating: Number(row.rating),
        title: row.title,
        comment: row.comment,
        reviewerName: row.reviewer_name,
        reviewerImage: row.user_id ? (avatars.get(row.user_id) ?? null) : null,
        photo: photos.get(row.id) ?? null,
        createdAt: new Date(row.created_at).toISOString(),
      }));

      shared = {
        ok: true,
        variant: {
          id: variant.id,
          sku: variant.sku,
          name: variant.name,
          productId: variant.product_id,
          productCode: variant.product_code,
          productName: variant.product_name,
          productSlug: variant.product_slug,
        },
        summary,
        reviews,
        pagination: {
          page,
          limit,
          total,
          totalPages: Math.max(1, Math.ceil(total / limit)),
        },
      };

      await writeCachedJson(
        cacheKey.redis_key,
        cacheKey.redis_ttl,
        shared,
        LOG_LABEL,
      );
    }

    /* A signed-out shopper is the normal case here, so a failed guard is not an
error — it just means there is form to offer yet. */
    let signedIn = false;
    let hasReview = false;
    /* TRUE while the shopper's own review still waits for an admin; the form is
   closed either way, but only a pending review gets the "once approved" note. */
    let reviewPending = false;

    const guard = await requireAuth({
      label: "GET /api/public/reviews",
      allowHigherRoles: true,
    });
    if (guard.ok) {
      const userId = guard.session.user.id;
      if (userId) {
        signedIn = true;
        const [ownRows] = await pool.query<OwnReviewRow[]>(
          `SELECT is_hidden
            FROM product_reviews
            WHERE variant_id = ? AND user_id = ?
            LIMIT 1`,
          [variant.id, userId],
        );
        hasReview = ownRows.length > 0;
        reviewPending = Boolean(ownRows[0]?.is_hidden);
      }
    }

    const payload: PublicReviewsResponse = {
      ...shared,
      viewer: { signedIn, hasReview, reviewPending },
    };

    return NextResponse.json(payload, {
      headers: {
        /* A review can be approved or removed at any moment; a stale page would
keep showing something an admin just hid. */
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    console.error("[PUBLIC REVIEWS - LIST]", err);
    return NextResponse.json(
      { error: "Could not load the reviews" },
      { status: 500 },
    );
  }
}
