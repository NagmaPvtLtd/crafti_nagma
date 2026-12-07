import { NextRequest, NextResponse } from "next/server";
import type { RowDataPacket } from "mysql2/promise";
import { requireAdmin } from "../../../../../utils/Auth/Auth.requireRole.util";
import { reviewVariantParamsSchema } from "../../../../../utils/zod-schema/review.schemas.zod";
import { invalidInput } from "../../../../../utils/Api/apiResponse.util";
import { getPool } from "../../../../../lib/Database/main.db";
import {
  fetchReviewPhotos,
  fetchUserAvatars,
  fetchVariantReviewSummary,
} from "../../../../../utils/Review/review.util";
import {
  AdminReview,
  AdminReviewVariantResponse,
} from "../../../../../types/Review/review.types";

/* -------------------------------------------------------------------------- */
/* Row shapes */
/* -------------------------------------------------------------------------- */

interface VariantDetailRow extends RowDataPacket {
  id: string;
  sku: string;
  name: string | null;
  status: string;
  product_id: string;
  product_code: string;
  product_name: string;
  product_slug: string;
  image_url: string | null;
}

interface ReviewRow extends RowDataPacket {
  id: string;
  rating: number | string;
  title: string | null;
  comment: string | null;
  reviewer_name: string;
  user_id: string | null;
  is_hidden: number | boolean;
  verified_purchase: number | boolean;
  created_at: string;
}

/* -------------------------------------------------------------------------- */
/* GET /api/admin/reviews/[variantId] */
/* -------------------------------------------------------------------------- */

/**
 * Returns one version's review header and every review on it, hidden ones included.
 *
 * @async
 * @function GET
 * @description Resolves the version from the URL by id or SKU, joins it to its product and a
 *              cover image, then reads its rating summary and its reviews newest first. Unlike
 *              the storefront route, hidden reviews are included here, because this is the
 *              moderation queue: `pendingCount` is `reviewCount - visibleCount`. Each review
 *              carries its single photo, the reviewer's Google profile picture and the
 *              `verifiedPurchase` flag recorded when it was submitted. Read-only:
 *              no writes, no transaction.
 *
 * @param {NextRequest} _req - Unused
 * @param {Object} context - Next.js route context
 * @param {Promise<{ variantId: string }>} context.params - `variantId` is a version id or SKU
 *                (2-100 chars), decoded before validation
 *
 * @returns {Promise<NextResponse>} JSON response with:
 *   - ok: always `true`
 *   - variant: `id`, `sku`, `name`, `status`, `imageUrl`, `productId`, `productCode`,
 *     `productName`, `productSlug`, `reviewCount`, `visibleCount`, `pendingCount` and
 *     `averageRating` over every review (`null` when there are none)
 *   - summary: `average`, `count` and the 5-to-1 `breakdown`, hidden reviews included
 *   - reviews: newest first, each with `id`, `rating`, `title`, `comment`, `reviewerName`,
 *     `reviewerId`, `reviewerImage`, `isHidden`, `verifiedPurchase`, `photo` and `createdAt`
 *
 * @throws {400} Validation error - the `variantId` segment is shorter than 2 or longer than 100 chars
 * @throws {401} Unauthorized - no session
 * @throws {401} Your session is no longer active. Please sign in again. - revoked session
 * @throws {403} Forbidden - role below admin
 * @throws {403} Account is not active - banned or suspended account
 * @throws {404} Version not found - no version matches the id or SKU
 * @throws {500} Could not load this version - a database query failed
 *
 * @description Workflow:
 *   1. Initialize server and database connection
 *   2. Require an admin and return the guard response when it fails
 *   3. Decode the `variantId` segment and validate it with `reviewVariantParamsSchema`
 *   4. Load the version by id or SKU with its product and a cover image (the version's first
 *      photo, else the product's first)
 *   5. Return `404` when no version matches
 *   6. Read every review of the version, newest first
 *   7. In parallel, read the rating summary over all reviews, the reviews' photos and the
 *      reviewers' profile pictures
 *   8. Map the rows to reviews, normalising `rating`, `isHidden`, `verifiedPurchase` and
 *      `createdAt`
 *   9. Count the visible reviews and derive `pendingCount` from the total
 *   10. Return `200` with the version header, summary and reviews, marked `Cache-Control: no-store`
 */
export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ variantId: string }> },
) {
  const guard = await requireAdmin({
    label: "GET /api/admin/reviews/[variantId]",
  });
  if (!guard.ok) return guard.response;

  const { variantId } = await context.params;
  const parsedParams = reviewVariantParamsSchema.safeParse({
    variantId: decodeURIComponent(variantId ?? "").trim(),
  });
  if (!parsedParams.success) {
    return invalidInput(parsedParams.error.flatten().fieldErrors);
  }
  const { variantId: variantRef } = parsedParams.data;

  const pool = await getPool();

  try {
    const [variantRows] = await pool.query<VariantDetailRow[]>(
      `SELECT v.id, v.sku, v.name, v.status,
        p.id AS product_id, p.code AS product_code,
        p.name AS product_name, p.slug AS product_slug,
        COALESCE(
        (SELECT f.url FROM imagekit_files f
        WHERE f.file_purpose = 'product_variant_image'
        AND f.entity_type = 'product_variant'
        AND f.entity_id = v.id
        ORDER BY f.sort_order ASC, f.created_at ASC, f.id ASC
        LIMIT 1),
        (SELECT f.url FROM imagekit_files f
        JOIN product_variants pv ON pv.id = f.entity_id
        WHERE f.file_purpose = 'product_variant_image'
        AND f.entity_type = 'product_variant'
        AND pv.product_id = p.id
        ORDER BY f.sort_order ASC, f.created_at ASC, f.id ASC
        LIMIT 1)
        ) AS image_url
        FROM product_variants v
        JOIN products p ON p.id = v.product_id
        WHERE v.id = ? OR v.sku = ?
        LIMIT 1`,
      [variantRef, variantRef],
    );

    const variant = variantRows[0];
    if (!variant) {
      return NextResponse.json({ error: "Version not found" }, { status: 404 });
    }

    const [reviewRows] = await pool.query<ReviewRow[]>(
      `SELECT id, rating, title, comment, reviewer_name, user_id,
        is_hidden, verified_purchase, created_at
        FROM product_reviews
        WHERE variant_id = ?
        ORDER BY created_at DESC, id DESC`,
      [variant.id],
    );

    const [summary, photos, avatars] = await Promise.all([
      fetchVariantReviewSummary(pool, variant.id, true),
      fetchReviewPhotos(
        pool,
        reviewRows.map((row) => row.id),
      ),
      fetchUserAvatars(
        pool,
        reviewRows.map((row) => row.user_id),
      ),
    ]);

    const reviews: AdminReview[] = reviewRows.map((row) => ({
      id: row.id,
      rating: Number(row.rating),
      title: row.title,
      comment: row.comment,
      reviewerName: row.reviewer_name,
      reviewerId: row.user_id,
      reviewerImage: row.user_id ? (avatars.get(row.user_id) ?? null) : null,
      isHidden: Boolean(row.is_hidden),
      verifiedPurchase: Boolean(row.verified_purchase),
      photo: photos.get(row.id) ?? null,
      createdAt: new Date(row.created_at).toISOString(),
    }));

    const visibleCount = reviews.filter((review) => !review.isHidden).length;

    const payload: AdminReviewVariantResponse = {
      ok: true,
      variant: {
        id: variant.id,
        sku: variant.sku,
        name: variant.name,
        status: variant.status === "active" ? "active" : "inactive",
        imageUrl: variant.image_url,
        productId: variant.product_id,
        productCode: variant.product_code,
        productName: variant.product_name,
        productSlug: variant.product_slug,
        reviewCount: reviews.length,
        visibleCount,
        pendingCount: reviews.length - visibleCount,
        averageRating: summary.count > 0 ? summary.average : null,
      },
      summary,
      reviews,
    };

    return NextResponse.json(payload, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    console.error("[ADMIN REVIEWS - DETAIL]", err);
    return NextResponse.json(
      { error: "Could not load this version" },
      { status: 500 },
    );
  }
}
