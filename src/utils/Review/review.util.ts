import "server-only";
import type { RowDataPacket } from "mysql2/promise";
import { DbExecutor } from "../../types/AuditLog/auditLog.types";
import {
  ReviewPhoto,
  ReviewRatingBucket,
  ReviewsSummary,
} from "../../types/Review/review.types";

/* -------------------------------------------------------------------------- */
/* Constants */
/* -------------------------------------------------------------------------- */

/**
 * Shown verbatim after a review is accepted. The review is stored hidden, so
 * this wording (and nothing else) is what the shopper reads back.
 */
export const REVIEW_SUBMIT_MESSAGE =
  "Your review has been submitted, it'll appear on the product page in less than 24 hours, thank you for your support";

/* Review limits (title/comment length, photos per review) live in
   `reviewLimit.util.ts`: that module is client-safe, so the form and the zod
   schemas share the same numbers instead of copying them. */

/* -------------------------------------------------------------------------- */
/* Row shapes */
/* -------------------------------------------------------------------------- */

export interface ReviewRatingRow extends RowDataPacket {
  rating: number | string;
  count: number | string;
}

export interface ReviewPhotoRow extends RowDataPacket {
  review_id: string;
  id: string;
  url: string;
  alt_text: string | null;
}

/* -------------------------------------------------------------------------- */
/* Queries */
/* -------------------------------------------------------------------------- */

/**
 * Approved rating summary for a set of variants.
 *
 * One grouped query instead of a per-variant round trip; variants without an
 * approved review simply have no row and read as a zero summary.
 */
export async function fetchVariantRatingSummaries(
  db: DbExecutor,
  variantIds: string[],
): Promise<Map<string, { average: number; count: number }>> {
  const unique = [...new Set(variantIds.filter(Boolean))];
  const summary = new Map<string, { average: number; count: number }>();
  if (unique.length === 0) return summary;

  const placeholders = unique.map(() => "?").join(", ");
  const [rows] = await db.query<(ReviewRatingRow & { variant_id: string })[]>(
    `SELECT variant_id,
      COUNT(*) AS count,
      ROUND(AVG(rating), 2) AS rating
      FROM product_reviews
      WHERE is_hidden = 0
      AND variant_id IN (${placeholders})
      GROUP BY variant_id`,
    unique,
  );

  for (const row of rows) {
    summary.set(row.variant_id, {
      average: Number(row.rating ?? 0),
      count: Number(row.count ?? 0),
    });
  }

  return summary;
}

/**
 * Rating breakdown (5 → 1) plus totals for one variant.
 *
 * @param includeHidden - admins see the true mix; shoppers only approved rows.
 */
export async function fetchVariantReviewSummary(
  db: DbExecutor,
  variantId: string,
  includeHidden = false,
): Promise<ReviewsSummary> {
  const hiddenClause = includeHidden ? "" : "AND is_hidden = 0";

  const [rows] = await db.query<ReviewRatingRow[]>(
    `SELECT rating AS rating, COUNT(*) AS count
      FROM product_reviews
      WHERE variant_id = ? ${hiddenClause}
      GROUP BY rating`,
    [variantId],
  );

  const counts = new Map<number, number>();
  let total = 0;
  let weighted = 0;
  for (const row of rows) {
    const rating = Number(row.rating);
    const count = Number(row.count);
    counts.set(rating, count);
    total += count;
    weighted += rating * count;
  }

  const breakdown: ReviewRatingBucket[] = [5, 4, 3, 2, 1].map((rating) => ({
    rating,
    count: counts.get(rating) ?? 0,
  }));

  return {
    average: total > 0 ? Number((weighted / total).toFixed(2)) : 0,
    count: total,
    breakdown,
  };
}

/**
 * The single photo attached to each of the given reviews.
 *
 * Review photos live in `imagekit_files` as originals
 * (`file_purpose = 'customer_review_photo'`, `entity_type = 'product_review'`,
 * `entity_id` = review id). One per review, so review id is enough to key on.
 */
export async function fetchReviewPhotos(
  db: DbExecutor,
  reviewIds: string[],
): Promise<Map<string, ReviewPhoto>> {
  const unique = [...new Set(reviewIds.filter(Boolean))];
  const photos = new Map<string, ReviewPhoto>();
  if (unique.length === 0) return photos;

  const placeholders = unique.map(() => "?").join(", ");
  const [rows] = await db.query<ReviewPhotoRow[]>(
    `SELECT entity_id AS review_id, id, url, alt_text
      FROM imagekit_files
      WHERE entity_type = 'product_review'
      AND file_purpose = 'customer_review_photo'
      AND entity_id IN (${placeholders})
      ORDER BY sort_order ASC, created_at ASC, id ASC`,
    unique,
  );

  for (const row of rows) {
    /* First photo wins — the column set allows exactly one. */
    if (photos.has(row.review_id)) continue;
    photos.set(row.review_id, {
      id: row.id,
      url: row.url,
      altText: row.alt_text ?? null,
    });
  }

  return photos;
}

/**
 * Google profile picture for a set of users.
 *
 * The latest profile picture wins (a re-consent updates the URL), and
 * accounts that never had one map to `null` so the UI falls back to initials.
 */
export async function fetchUserAvatars(
  db: DbExecutor,
  userIds: (string | null | undefined)[],
): Promise<Map<string, string>> {
  const unique = [
    ...new Set(userIds.filter((id): id is string => Boolean(id))),
  ];
  const avatars = new Map<string, string>();
  if (unique.length === 0) return avatars;

  const placeholders = unique.map(() => "?").join(", ");
  const [rows] = await db.query<
    (RowDataPacket & { id: string; google_profile_picture: string | null })[]
  >(
    `SELECT id, google_profile_picture
      FROM users
      WHERE id IN (${placeholders})`,
    unique,
  );

  for (const row of rows) {
    if (row.google_profile_picture) {
      avatars.set(row.id, row.google_profile_picture);
    }
  }

  return avatars;
}
