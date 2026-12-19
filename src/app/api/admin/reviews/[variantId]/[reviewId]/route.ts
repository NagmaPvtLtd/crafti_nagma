import { NextRequest, NextResponse } from "next/server";
import type { ResultSetHeader, RowDataPacket } from "mysql2/promise";
import { requireAdmin } from "../../../../../../utils/Auth/Auth.requireRole.util";
import {
  reviewVariantReviewParamsSchema,
  reviewVisibilitySchema,
} from "../../../../../../utils/zod/review.schemas.zod";
import {
  apiError,
  invalidInput,
} from "../../../../../../utils/Api/apiResponse.util";
import { getPool } from "../../../../../../lib/Database/main.db";
import { getCurrentDateTime } from "../../../../../../utils/ValueFetcher/getDateTime.util";
import { auditLog } from "../../../../../../services/AuditLog.service";
import {
  AdminReviewDeleteResponse,
  AdminReviewUpdateResponse,
} from "../../../../../../types/Review/review.types";
import { ImageKitService } from "../../../../../../services/Imagekit.service";
import {
  invalidateVariantCache,
  invalidateVariantReviewsCache,
} from "../../../../../../utils/Product/productCache.util";

interface ReviewStateRow extends RowDataPacket {
  id: string;
  variant_id: string | null;
  product_id: string;
  reviewer_name: string;
  is_hidden: number | boolean;
}

interface PhotoRow extends RowDataPacket {
  id: string;
  file_id: string | null;
}

/** Route params: the variant the dialog was opened for and the review row. */
type ReviewRouteContext = {
  params: Promise<{ variantId: string; reviewId: string }>;
};

/* -------------------------------------------------------------------------- */
/* PATCH /api/admin/reviews/[variantId]/[reviewId] — the tick */
/* -------------------------------------------------------------------------- */

/**
 * Approves or re-hides one review of the given version.
 *
 * @async
 * @function PATCH
 * @description The moderation switch: `{ isHidden: false }` publishes the review to the
 *              storefront and `{ isHidden: true }` returns it to the queue, so a mistaken
 *              approval can be undone without the shopper resubmitting. Only `is_hidden` and
 *              `updated_at` are written, and only when the submitted state differs from the
 *              stored one — a click on the current state is a no-op, not an audit entry. When
 *              the state actually changes, the variant's cached public product page and its
 *              cached review pages in Redis are invalidated (best effort). The audit row is
 *              written after the update and an audit failure never breaks the response.
 *
 * @param {NextRequest} req - The incoming HTTP request with a JSON body
 * @param {ReviewRouteContext} context - Next.js route context
 * @param {Promise<{ variantId: string, reviewId: string }>} context.params - `variantId` scopes
 *                the lookup (version id or SKU, 2-100 chars) and `reviewId` is the review row id
 *
 * @body {boolean} isHidden - `false` publishes the review, `true` hides it again (required)
 *
 * @returns {Promise<NextResponse>} JSON response with:
 *   - ok: always `true`
 *   - review: `id` and the resulting `isHidden`
 *
 * @throws {400} Validation error - a route param is invalid, or the body is not `{ isHidden: boolean }`
 * @throws {401} Unauthorized - no session
 * @throws {401} Your session is no longer active. Please sign in again. - revoked session
 * @throws {403} Forbidden - role below admin
 * @throws {403} Account is not active - banned or suspended account
 * @throws {404} Review not found - unknown id, or the review belongs to another version
 * @throws {500} Could not update this review - a database query failed
 *
 * @description Workflow:
 *   1. Initialize server and database connection
 *   2. Require an admin and return the guard response when it fails
 *   3. Read the admin id from the session for the audit entry
 *   4. Decode and validate `variantId` and `reviewId` with `reviewVariantReviewParamsSchema`
 *   5. Parse the JSON body and validate it with `reviewVisibilitySchema`
 *   6. Open a connection and load the review, scoped to `id = reviewId AND variant_id = variantId`
 *   7. Return `404` when the review is missing or belongs to another version
 *   8. Skip the write when the stored `is_hidden` already matches the requested state
 *   9. Otherwise update `is_hidden` and `updated_at` on `product_reviews`
 *   10. When `review.variant_id` is set, invalidate the variant's cached public product page
 *       (`invalidateVariantCache`) and cached review pages (`invalidateVariantReviewsCache`)
 *   11. Write the `UPDATE`/`PRODUCT_REVIEW` audit row with variant, product, reviewer and new
 *       state, swallowing any audit failure
 *   12. Return `200` with the review id and its new `isHidden`, marked `Cache-Control: no-store`
 *   13. Release the connection in `finally`
 */
export async function PATCH(req: NextRequest, context: ReviewRouteContext) {
  const guard = await requireAdmin({
    label: "PATCH /api/admin/reviews/[variantId]/[reviewId]",
  });
  if (!guard.ok) return guard.response;

  const adminId = guard.session.user.id ?? null;

  const params = await context.params;
  const parsedParams = reviewVariantReviewParamsSchema.safeParse({
    variantId: decodeURIComponent(params.variantId ?? "").trim(),
    reviewId: decodeURIComponent(params.reviewId ?? "").trim(),
  });
  if (!parsedParams.success) {
    return invalidInput(parsedParams.error.flatten().fieldErrors);
  }
  const { variantId: variantKey, reviewId: id } = parsedParams.data;

  const body = await req.json().catch(() => null);
  const parsed = reviewVisibilitySchema.safeParse(body);
  if (!parsed.success) return invalidInput(parsed.error.flatten().fieldErrors);

  const { isHidden } = parsed.data;

  const pool = await getPool();
  const conn = await pool.getConnection();

  try {
    const [rows] = await conn.query<ReviewStateRow[]>(
      `SELECT id, variant_id, product_id, reviewer_name, is_hidden
       FROM product_reviews
       WHERE id = ? AND variant_id = ?
       LIMIT 1`,
      [id, variantKey],
    );

    const review = rows[0];
    if (!review) {
      return NextResponse.json({ error: "Review not found" }, { status: 404 });
    }

    const wasHidden = Boolean(review.is_hidden);

    /* A click on the state it is already in is a no-op, not a write. */
    if (wasHidden !== isHidden) {
      await conn.query<ResultSetHeader>(
        `UPDATE product_reviews
         SET is_hidden = ?, updated_at = ?
         WHERE id = ?`,
        [isHidden ? 1 : 0, getCurrentDateTime(), id],
      );

      if (review.variant_id) {
        await invalidateVariantCache(review.variant_id);
        await invalidateVariantReviewsCache(review.variant_id);
      }

      try {
        await auditLog.log(pool, {
          userId: adminId,
          action: "UPDATE",
          entityType: "PRODUCT_REVIEW",
          entityId: id,
          description: isHidden
            ? `Review hidden again. [variantId=${review.variant_id ?? "none"}]`
            : `Review approved. [variantId=${review.variant_id ?? "none"}]`,
          metadata: {
            variantId: review.variant_id,
            productId: review.product_id,
            reviewerName: review.reviewer_name,
            isHidden,
          },
        });
      } catch {
        /* audit must never break the response */
      }
    }

    const payload: AdminReviewUpdateResponse = {
      ok: true,
      review: { id, isHidden },
    };

    return NextResponse.json(payload, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    console.error("[ADMIN REVIEWS - PATCH]", err);
    return NextResponse.json(
      { error: "Could not update this review" },
      { status: 500 },
    );
  } finally {
    conn.release();
  }
}

/* -------------------------------------------------------------------------- */
/* DELETE /api/admin/reviews/[variantId]/[reviewId] — the cross */
/* -------------------------------------------------------------------------- */

/**
 * Deletes one review of the given version together with its photo.
 *
 * @async
 * @function DELETE
 * @description Removes the review row and every `imagekit_files` row attached to it, after the
 *              images themselves are deleted from ImageKit. The file goes first on purpose: a row
 *              whose file is gone can be cleaned up later, while an orphaned upload keeps being
 *              paid for. A refused ImageKit deletion therefore keeps the review intact and
 *              answers `502`, so the admin can retry. The review's own photo folder is removed
 *              afterwards as best effort; the two `DELETE` statements run in one transaction and
 *              the audit row is written after the commit. After the commit, the variant's cached
 *              public product page and its cached review pages in Redis are invalidated (best
 *              effort).
 *
 * @param {NextRequest} _req - Unused
 * @param {ReviewRouteContext} context - Next.js route context
 * @param {Promise<{ variantId: string, reviewId: string }>} context.params - `variantId` scopes
 *                the lookup (version id or SKU, 2-100 chars) and `reviewId` is the review to
 *                delete
 *
 * @returns {Promise<NextResponse>} JSON response with:
 *   - ok: always `true`
 *   - deleted: `reviewId` and the number of `photos` removed
 *
 * @throws {400} Validation error - a route param is shorter than 2 or longer than 100 chars
 * @throws {401} Unauthorized - no session
 * @throws {401} Your session is no longer active. Please sign in again. - revoked session
 * @throws {403} Forbidden - role below admin
 * @throws {403} Account is not active - banned or suspended account
 * @throws {404} Review not found - unknown id, or the review belongs to another version
 * @throws {502} PHOTO_DELETE_FAILED - ImageKit refused the file deletion, so the review was kept
 * @throws {500} Could not delete this review - a database query failed
 *
 * @description Workflow:
 *   1. Initialize server and database connection
 *   2. Require an admin and return the guard response when it fails
 *   3. Read the admin id from the session for the audit entry
 *   4. Decode and validate `variantId` and `reviewId` with `reviewVariantReviewParamsSchema`
 *   5. Open a connection and load the review, scoped to `id = reviewId AND variant_id = variantId`
 *   6. Return `404` when the review is missing or belongs to another version
 *   7. Collect the review's `imagekit_files` rows (`entity_type = 'product_review'`)
 *   8. Delete each stored file from ImageKit and answer `502 PHOTO_DELETE_FAILED` when one refuses
 *   9. Delete the review's own photo folder, best effort, so a failure never blocks the delete
 *   10. Begin a transaction and delete the `imagekit_files` rows of the review
 *   11. Delete the `product_reviews` row and commit
 *   12. When `review.variant_id` is set, invalidate the variant's cached public product page
 *       (`invalidateVariantCache`) and cached review pages (`invalidateVariantReviewsCache`)
 *   13. Write the `DELETE`/`PRODUCT_REVIEW` audit row, swallowing any audit failure
 *   14. Return `200` with the review id and the number of photos removed
 *   15. Roll back on error and release the connection in `finally`
 */
export async function DELETE(_req: NextRequest, context: ReviewRouteContext) {
  const guard = await requireAdmin({
    label: "DELETE /api/admin/reviews/[variantId]/[reviewId]",
  });
  if (!guard.ok) return guard.response;

  const adminId = guard.session.user.id ?? null;

  const params = await context.params;
  const parsedParams = reviewVariantReviewParamsSchema.safeParse({
    variantId: decodeURIComponent(params.variantId ?? "").trim(),
    reviewId: decodeURIComponent(params.reviewId ?? "").trim(),
  });
  if (!parsedParams.success) {
    return invalidInput(parsedParams.error.flatten().fieldErrors);
  }
  const { variantId: variantKey, reviewId: id } = parsedParams.data;

  const pool = await getPool();
  const conn = await pool.getConnection();

  try {
    const [rows] = await conn.query<ReviewStateRow[]>(
      `SELECT id, variant_id, product_id, reviewer_name, is_hidden
       FROM product_reviews
       WHERE id = ? AND variant_id = ?
       LIMIT 1`,
      [id, variantKey],
    );

    const review = rows[0];
    if (!review) {
      return NextResponse.json({ error: "Review not found" }, { status: 404 });
    }

    const [photoRows] = await conn.query<PhotoRow[]>(
      `SELECT id, file_id
       FROM imagekit_files
       WHERE entity_type = 'product_review'
       AND entity_id = ?`,
      [id],
    );

    /* ---- 1. ImageKit first: DB rows can be freed after, escapees cannot ---- */
    for (const photo of photoRows) {
      if (!photo.file_id) continue;
      const deleted = await ImageKitService.deleteFileStrict(photo.file_id, {
        userId: adminId,
        entityType: "IMAGEKIT_FILE",
        entityId: photo.id,
        metadata: {
          scope: "review-photo",
          reviewId: id,
          fileId: photo.file_id,
        },
      });
      if (!deleted) {
        return apiError(
          502,
          "PHOTO_DELETE_FAILED",
          "Could not delete the review photo, so the review was kept",
        );
      }
    }

    /* ---- 2. the folder held only those photos, so it goes too ---- */
    await ImageKitService.deleteFolderPath(
      ImageKitService.envFolder(
        "reviews",
        review.variant_id ?? variantKey,
        review.id,
      ),
    );

    /* ---- 3. rows and review in one transaction ---- */
    await conn.beginTransaction();

    await conn.query<ResultSetHeader>(
      `DELETE FROM imagekit_files
       WHERE entity_type = 'product_review'
       AND entity_id = ?`,
      [id],
    );

    await conn.query<ResultSetHeader>(
      `DELETE FROM product_reviews WHERE id = ?`,
      [id],
    );

    await conn.commit();

    if (review.variant_id) {
      await invalidateVariantCache(review.variant_id);
      await invalidateVariantReviewsCache(review.variant_id);
    }

    try {
      await auditLog.log(pool, {
        userId: adminId,
        action: "DELETE",
        entityType: "PRODUCT_REVIEW",
        entityId: id,
        description: `Review deleted. [variantId=${review.variant_id ?? "none"}, photos=${photoRows.length}]`,
        metadata: {
          variantId: review.variant_id,
          productId: review.product_id,
          reviewerName: review.reviewer_name,
          photosDeleted: photoRows.length,
        },
      });
    } catch {
      /* audit must never break the response */
    }

    const payload: AdminReviewDeleteResponse = {
      ok: true,
      deleted: { reviewId: id, photos: photoRows.length },
    };

    return NextResponse.json(payload, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    await conn.rollback().catch(() => {});
    console.error("[ADMIN REVIEWS - DELETE]", err);
    return NextResponse.json(
      { error: "Could not delete this review" },
      { status: 500 },
    );
  } finally {
    conn.release();
  }
}
