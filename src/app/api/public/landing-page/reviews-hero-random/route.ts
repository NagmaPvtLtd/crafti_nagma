import { NextResponse } from "next/server";
import type { RowDataPacket } from "mysql2/promise";

import { getPool } from "../../../../../lib/Database/main.db";
import { fetchUserAvatars } from "../../../../../utils/Review/review.util";
import {
  PublicSpotlightReview,
  SpotlightReviewsResponse,
} from "../../../../../types/Review/review.types";

/** The strip always shows ten cards; the query string cannot change it. */
const SPOTLIGHT_LIMIT = 10;

/* -------------------------------------------------------------------------- */
/* Row shapes */
/* -------------------------------------------------------------------------- */

interface SpotlightRow extends RowDataPacket {
  id: string;
  rating: number | string;
  title: string | null;
  comment: string | null;
  reviewer_name: string;
  user_id: string | null;
  created_at: string;
  variant_id: string | null;
  variant_sku: string | null;
  variant_name: string | null;
  product_code: string | null;
  product_name: string | null;
}

/* -------------------------------------------------------------------------- */
/* GET /api/public/landing-page/reviews-hero-random */
/* -------------------------------------------------------------------------- */

/**
 * Returns a random draw of approved reviews for the landing testimonial strip.
 *
 * @async
 * @function GET
 * @description Picks up to ten approved reviews (`is_hidden = 0`) in random order,
 * so every page load shows a different handful. The count is fixed at `SPOTLIGHT_LIMIT`
 * and any `limit` query parameter is ignored: the strip is built around ten cards.
 *
 * While more than ten approved reviews exist, every card belongs to a different
 * shopper (matched on `user_id`, falling back to `reviewer_name`), so someone who
 * reviewed twenty versions still takes one card. With ten reviews or fewer there is
 * nothing to spread out, so all of them are returned and a name may repeat.
 *
 * Each row carries the reviewer, their Google profile picture, the stars and the
 * words, plus the product code and version SKU behind `Open product` — that is the
 * exact URL the product page reads its preselected version from. Avatars come from
 * `users.google_profile_picture`; a shopper without one maps to `null` and the UI
 * falls back to initials. No auth is required — this is public storefront copy.
 * Read-only: no writes, no transaction. The draw is never cached.
 *
 * @returns {Promise<NextResponse>} JSON response with:
 * - ok: always `true`
 * - reviews: at most ten random reviews, one per shopper when there are more than
 *   ten, each with `id`, `rating`, `title`, `comment`, `reviewerName`,
 *   `reviewerImage`, `productCode`, `productName`, `variantId`,
 *   `variantName` (name, else SKU), `variantSku` and `createdAt`
 *
 * @throws {500} Could not load the reviews - a database query failed
 *
 * @description Workflow:
 * 1. Initialize server and database connection
 * 2. Rank the approved reviews, one random row per shopper, and count them
 * 3. Keep every rank-1 row when there are more than ten reviews; keep all rows
 *    when there are ten or fewer
 * 4. Read the reviewers' Google profile pictures in one query
 * 5. Map the rows to reviews, normalising `rating`, the version label and `createdAt`
 * 6. Return `200` with `Cache-Control: no-store`
 */
export async function GET() {
  try {
    const pool = await getPool();

    /* `reviewer_rank` collapses each shopper to one random review, so a single
       person cannot fill the strip. `approved_total` decides whether that spread
       is in force: above ten reviews only rank 1 survives, at ten or below every
       review is kept so the strip is never left half empty.

       `ORDER BY RAND()` is fine at this table's size, and a fresh draw on every
       request is the whole point: a cached strip would repeat the same faces. */
    const [rows] = await pool.query<SpotlightRow[]>(
      `SELECT r.id, r.rating, r.title, r.comment, r.reviewer_name,
              r.user_id, r.created_at,
              v.id AS variant_id, v.sku AS variant_sku, v.name AS variant_name,
              p.code AS product_code, p.name AS product_name
       FROM (
         SELECT id,
                ROW_NUMBER() OVER (
                  PARTITION BY COALESCE(user_id, reviewer_name)
                  ORDER BY RAND()
                ) AS reviewer_rank,
                COUNT(*) OVER () AS approved_total
         FROM product_reviews
         WHERE is_hidden = 0
       ) ranked
       JOIN product_reviews r ON r.id = ranked.id
       LEFT JOIN product_variants v ON v.id = r.variant_id
       LEFT JOIN products p ON p.id = r.product_id
       WHERE ranked.approved_total <= ? OR ranked.reviewer_rank = 1
       ORDER BY RAND()
       LIMIT ?`,
      [SPOTLIGHT_LIMIT, SPOTLIGHT_LIMIT],
    );

    const avatars = await fetchUserAvatars(
      pool,
      rows.map((row) => row.user_id),
    );

    const reviews: PublicSpotlightReview[] = rows.map((row) => ({
      id: row.id,
      rating: Number(row.rating),
      title: row.title,
      comment: row.comment,
      reviewerName: row.reviewer_name,
      reviewerImage: row.user_id ? (avatars.get(row.user_id) ?? null) : null,
      productCode: row.product_code,
      productName: row.product_name,
      variantId: row.variant_id,
      variantName: row.variant_name?.trim() || row.variant_sku,
      variantSku: row.variant_sku,
      createdAt: new Date(row.created_at).toISOString(),
    }));

    const payload: SpotlightReviewsResponse = { ok: true, reviews };

    return NextResponse.json(payload, {
      headers: {
        /* Every refresh draws a new set; a stale strip would show the same
           reviewers until the browser cache said otherwise. */
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    console.error("[PUBLIC REVIEWS - HERO RANDOM]", err);
    return NextResponse.json(
      { error: "Could not load the reviews" },
      { status: 500 },
    );
  }
}
