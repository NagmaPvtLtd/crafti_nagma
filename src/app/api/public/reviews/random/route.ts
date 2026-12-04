import { NextRequest, NextResponse } from "next/server";
import type { RowDataPacket } from "mysql2/promise";

import { getPool } from "../../../../../lib/Database/main.db";
import { invalidInput } from "../../../../../utils/Api/apiResponse.util";
import { fetchUserAvatars } from "../../../../../utils/Review/review.util";
import { spotlightReviewsQuerySchema } from "../../../../../utils/zod-schema/review.schemas.zod";
import {
  PublicSpotlightReview,
  SpotlightReviewsResponse,
} from "../../../../../types/Review/review.types";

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
/* GET /api/public/reviews/random */
/* -------------------------------------------------------------------------- */

/**
 * Returns a random draw of approved reviews for the landing testimonial strip.
 *
 * @async
 * @function GET
 * @description Picks at most `limit` approved reviews (`is_hidden = 0`) in random order, so
 * every page load shows a different handful. Each row carries the reviewer, their Google
 * profile picture, the stars and the words, plus the product code and version SKU behind
 * `Open product` — that is the exact URL the product page reads its preselected version from.
 * One shopper may have reviewed several versions, so the draw is de-duplicated by reviewer and
 * over-fetches `limit * 2` rows to still fill the strip. Avatars come from
 * `users.google_profile_picture`; a shopper without one maps to `null` and the UI falls back
 * to initials. No auth is required — this is public storefront copy. Read-only: no writes, no
 * transaction. The draw is never cached.
 *
 * @param {NextRequest} req - The incoming HTTP request with query parameters
 *
 * @query {number} [limit] - Reviews to draw (1-20, default: 10)
 *
 * @returns {Promise<NextResponse>} JSON response with:
 * - ok: always `true`
 * - reviews: random, de-duplicated, each with `id`, `rating`, `title`, `comment`,
 *   `reviewerName`, `reviewerImage`, `productCode`, `productName`, `variantId`,
 *   `variantName` (name, else SKU), `variantSku` and `createdAt`
 *
 * @throws {400} Validation error - `limit` out of range
 * @throws {500} Could not load the reviews - a database query failed
 *
 * @description Workflow:
 * 1. Initialize server and database connection
 * 2. Read `limit` and validate it with `spotlightReviewsQuerySchema`
 * 3. Read `limit * 2` random approved reviews joined to their version and product
 * 4. Keep the first row per reviewer (user id, else name) until `limit` is reached
 * 5. Read the reviewers' Google profile pictures in one query
 * 6. Map the rows to reviews, normalising `rating`, the version label and `createdAt`
 * 7. Return `200` with `Cache-Control: no-store`
 */
export async function GET(req: NextRequest) {
  const url = new URL(req.url);
  const parsed = spotlightReviewsQuerySchema.safeParse({
    limit: url.searchParams.get("limit") ?? undefined,
  });
  if (!parsed.success) {
    return invalidInput(parsed.error.flatten().fieldErrors);
  }

  const { limit } = parsed.data;

  const pool = await getPool();

  try {
    /* `ORDER BY RAND()` is fine at this table's size, and a fresh draw on every
       request is the whole point: a cached strip would repeat the same faces. */
    const [rows] = await pool.query<SpotlightRow[]>(
      `SELECT r.id, r.rating, r.title, r.comment, r.reviewer_name,
              r.user_id, r.created_at,
              v.id AS variant_id, v.sku AS variant_sku, v.name AS variant_name,
              p.code AS product_code, p.name AS product_name
       FROM product_reviews r
       LEFT JOIN product_variants v ON v.id = r.variant_id
       LEFT JOIN products p ON p.id = r.product_id
       WHERE r.is_hidden = 0
       ORDER BY RAND()
       LIMIT ?`,
      [limit * 2],
    );

    /* One card per shopper: the same person reviewing three versions should not
       fill the strip, so the over-fetched rows are collapsed here. */
    const picked: SpotlightRow[] = [];
    const seenReviewers = new Set<string>();
    for (const row of rows) {
      const key = row.user_id ?? row.reviewer_name;
      if (seenReviewers.has(key)) continue;
      seenReviewers.add(key);
      picked.push(row);
      if (picked.length === limit) break;
    }

    const avatars = await fetchUserAvatars(
      pool,
      picked.map((row) => row.user_id),
    );

    const reviews: PublicSpotlightReview[] = picked.map((row) => ({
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
    console.error("[PUBLIC REVIEWS - RANDOM]", err);
    return NextResponse.json(
      { error: "Could not load the reviews" },
      { status: 500 },
    );
  }
}
