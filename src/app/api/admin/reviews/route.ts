import { NextRequest, NextResponse } from "next/server";
import type { RowDataPacket } from "mysql2/promise";
import { requireAdmin } from "../../../../utils/Auth/Auth.requireRole.util";
import { reviewListQuerySchema } from "../../../../utils/zod-schema/review.schemas.zod";
import { invalidInput } from "../../../../utils/Api/apiResponse.util";
import { getPool } from "../../../../lib/Database/main.db";
import {
  AdminReviewProduct,
  AdminReviewsListResponse,
  AdminReviewVariant,
} from "../../../../types/Review/review.types";
import { getCurrentDateTime } from "../../../../utils/ValueFetcher/getDateTime.util";

/* -------------------------------------------------------------------------- */
/* Row shapes */
/* -------------------------------------------------------------------------- */

interface ReviewGroupRow extends RowDataPacket {
  variant_id: string;
  total: number | string;
  visible: number | string;
  pending: number | string;
  average_rating: number | string | null;
  last_review_at: string;
}

interface VariantInfoRow extends RowDataPacket {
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

/* -------------------------------------------------------------------------- */
/* GET /api/admin/reviews */
/* -------------------------------------------------------------------------- */

/**
 * Lists the product versions that hold reviews, grouped under their product.
 *
 * @async
 * @function GET
 * @description Reads `product_reviews` grouped by `variant_id` and joins each reviewed version
 *              to its product and a cover image, then flattens the result into one row per
 *              product. A product appears only when one of its versions holds a review, and a
 *              version only when it holds one, so the list never shows an empty row; disabled
 *              versions stay listed because their reviews stay too. `pendingCount` counts the
 *              hidden rows (the moderation backlog) and `visibleCount` the approved ones. A
 *              product's `averageRating` is weighted by review count, so one 5-star review
 *              cannot outweigh many lower ones. Read-only: no writes, no transaction.
 *
 * @param {NextRequest} req - The incoming HTTP request with query parameters
 *
 * @query {string} [search] - Matches product name, product code or version SKU (max 100 chars,
 *                default: "")
 * @query {number} [page] - Products page to return (1-10000, default: 1)
 * @query {number} [limit] - Products per page (1-50, default: 20)
 *
 * @returns {Promise<NextResponse>} JSON response with:
 *   - ok: always `true`
 *   - generatedAt: server timestamp of the response
 *   - query: the `search`, `page` and `limit` actually applied
 *   - pagination: `page`, `limit`, `total` products and `totalPages`
 *   - products: one entry per product with `id`, `code`, `name`, `slug`, `imageUrl`,
 *     `reviewCount`, `visibleCount`, `pendingCount`, `averageRating` and the `variants` that
 *     hold reviews (`id`, `sku`, `name`, `status`, `imageUrl`, `reviewCount`, `visibleCount`,
 *     `pendingCount`, `averageRating`)
 *
 * @throws {400} Validation error - `page`/`limit` out of range or `search` longer than 100 chars
 * @throws {401} Unauthorized - no session
 * @throws {401} Your session is no longer active. Please sign in again. - revoked session
 * @throws {403} Forbidden - role below admin
 * @throws {403} Account is not active - banned or suspended account
 * @throws {500} Could not load the reviews - a database query failed
 *
 * @description Workflow:
 *   1. Initialize server and database connection
 *   2. Require an admin and return the guard response when it fails
 *   3. Read `search`, `page` and `limit` and validate them with `reviewListQuerySchema`
 *   4. Compute the offset from the page and limit
 *   5. Group `product_reviews` by `variant_id`: total, visible, pending, average rating and the
 *      newest review time
 *   6. Return an empty page immediately when no version holds a review
 *   7. Load the reviewed versions with their product and a cover image (the version's first
 *      photo, else the product's first)
 *   8. Filter the versions by the search term over product name, product code and version SKU
 *   9. Group the matching versions by product and order products by their newest review
 *   10. Slice the requested page of products
 *   11. Build each product row, sorting its versions by review count then SKU and computing the
 *       review-weighted average rating across its rated versions
 *   12. Return `200` with the products and pagination, marked `Cache-Control: no-store`
 */
export async function GET(req: NextRequest) {
  const guard = await requireAdmin({ label: "GET /api/admin/reviews" });
  if (!guard.ok) return guard.response;

  const url = new URL(req.url);
  const parsedQuery = reviewListQuerySchema.safeParse({
    search: url.searchParams.get("search") ?? undefined,
    page: url.searchParams.get("page") ?? undefined,
    limit: url.searchParams.get("limit") ?? undefined,
  });
  if (!parsedQuery.success) {
    return invalidInput(parsedQuery.error.flatten().fieldErrors);
  }

  const { search, page, limit } = parsedQuery.data;
  const offset = (page - 1) * limit;

  const pool = await getPool();

  try {
    /* ---- 1. per-version totals ---- */
    const [groupRows] = await pool.query<ReviewGroupRow[]>(
      `SELECT variant_id,
        COUNT(*) AS total,
        SUM(is_hidden = 0) AS visible,
        SUM(is_hidden = 1) AS pending,
        ROUND(AVG(rating), 2) AS average_rating,
        MAX(created_at) AS last_review_at
        FROM product_reviews
        WHERE variant_id IS NOT NULL
        GROUP BY variant_id`,
    );

    if (groupRows.length === 0) {
      const empty: AdminReviewsListResponse = {
        ok: true,
        generatedAt: getCurrentDateTime(),
        query: { search, page, limit },
        pagination: { page, limit, total: 0, totalPages: 1 },
        products: [],
      };
      return NextResponse.json(empty, {
        headers: { "Cache-Control": "no-store" },
      });
    }

    const groupByVariant = new Map(
      groupRows.map((row) => [row.variant_id, row]),
    );
    const reviewedVariantIds = [...groupByVariant.keys()];

    /* ---- 2. the reviewed versions, with their product ---- */
    const placeholders = reviewedVariantIds.map(() => "?").join(", ");

    const [variantRows] = await pool.query<VariantInfoRow[]>(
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
        WHERE v.id IN (${placeholders})`,
      reviewedVariantIds,
    );

    /* ---- 3. search over the product, its code and the version SKU ---- */
    const term = search.toLowerCase();
    const matchingVariants = term
      ? variantRows.filter(
          (row) =>
            row.product_name.toLowerCase().includes(term) ||
            row.product_code.toLowerCase().includes(term) ||
            row.sku.toLowerCase().includes(term),
        )
      : variantRows;

    const byProduct = new Map<string, VariantInfoRow[]>();
    for (const row of matchingVariants) {
      const list = byProduct.get(row.product_id) ?? [];
      list.push(row);
      byProduct.set(row.product_id, list);
    }

    /* ---- 4. newest review first, then page the products ---- */
    const latestReviewTime = (productId: string) =>
      Math.max(
        ...byProduct
          .get(productId)!
          .map((row) =>
            new Date(groupByVariant.get(row.id)?.last_review_at ?? 0).getTime(),
          ),
      );

    const orderedProductIds = [...byProduct.keys()].sort(
      (a, b) => latestReviewTime(b) - latestReviewTime(a),
    );

    const total = orderedProductIds.length;
    const pageIds = orderedProductIds.slice(offset, offset + limit);

    const products: AdminReviewProduct[] = pageIds.map((productId) => {
      const rows = byProduct.get(productId) ?? [];
      const first = rows[0];

      const variants: AdminReviewVariant[] = rows
        .map((row) => {
          const group = groupByVariant.get(row.id);
          return {
            id: row.id,
            sku: row.sku,
            name: row.name,
            status: row.status === "active" ? "active" : "inactive",
            imageUrl: row.image_url,
            reviewCount: Number(group?.total ?? 0),
            visibleCount: Number(group?.visible ?? 0),
            pendingCount: Number(group?.pending ?? 0),
            averageRating:
              group?.average_rating === null ||
              group?.average_rating === undefined
                ? null
                : Number(group.average_rating),
          } satisfies AdminReviewVariant;
        })
        .sort(
          (a, b) => b.reviewCount - a.reviewCount || a.sku.localeCompare(b.sku),
        );

      const reviewCount = variants.reduce((sum, v) => sum + v.reviewCount, 0);
      const rated = variants.filter((v) => v.averageRating !== null);

      return {
        id: productId,
        code: first.product_code,
        name: first.product_name,
        slug: first.product_slug,
        imageUrl: variants.find((v) => v.imageUrl)?.imageUrl ?? null,
        reviewCount,
        visibleCount: variants.reduce((sum, v) => sum + v.visibleCount, 0),
        pendingCount: variants.reduce((sum, v) => sum + v.pendingCount, 0),
        /* Weighted by review count: a lone 5 must not outweigh fifty 4s. */
        averageRating:
          rated.length === 0
            ? null
            : Number(
                (
                  rated.reduce(
                    (sum, v) => sum + (v.averageRating ?? 0) * v.reviewCount,
                    0,
                  ) / reviewCount
                ).toFixed(2),
              ),
        variants,
      } satisfies AdminReviewProduct;
    });

    const payload: AdminReviewsListResponse = {
      ok: true,
      generatedAt: getCurrentDateTime(),
      query: { search, page, limit },
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
      products,
    };

    return NextResponse.json(payload, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    console.error("[ADMIN REVIEWS - LIST]", err);
    return NextResponse.json(
      { error: "Could not load the reviews" },
      { status: 500 },
    );
  }
}
