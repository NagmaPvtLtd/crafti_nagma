import { NextRequest, NextResponse } from "next/server";
import type { RowDataPacket } from "mysql2/promise";

import { getPool } from "../../../../lib/Database/main.db";
import { requireManager } from "../../../../utils/Auth/Auth.requireRole.util";
import { parseRange } from "../../../../utils/AdminRange/adminRange.utils";
import { fetchTrend } from "../../../../utils/AdminRange/adminTrend.util";

/* ------------------------------------------------------------------ */
/*  Row shapes                                                         */
/* ------------------------------------------------------------------ */

type SummaryRow = RowDataPacket & {
  total_saves: number | string;
  total_shoppers: number | string;
  saved_variants: number | string;
  saved_products: number | string;
};

type TopProductRow = RowDataPacket & {
  id: string;
  code: string;
  name: string;
  saves: number | string;
  shoppers: number | string;
};

type TopVariantRow = RowDataPacket & {
  variant_id: string;
  sku: string;
  variant_name: string | null;
  product_name: string;
  product_code: string;
  saves: number | string;
};

/* ------------------------------------------------------------------ */
/*  Fetchers                                                           */
/* ------------------------------------------------------------------ */

/**
 * Reads the all-time wishlist totals in one round trip.
 *
 * @param {Object} pool - The shared mysql2 pool
 * @returns {Promise<Object>} `totalSaves`, `totalShoppers`, `savedVariants` and
 *          `savedProducts`, all exact numbers
 *
 * @description `saves` counts rows (unique per shopper + version thanks to
 *              `uq_wishlist_user_variant`), `shoppers` counts distinct people. They differ
 *              on purpose: one shopper who saved three versions is one shopper, three saves.
 */
async function fetchSummary(p: Awaited<ReturnType<typeof getPool>>) {
  const [rows] = await p.query<SummaryRow[]>(`
    SELECT
      (SELECT COUNT(*) FROM wishlist_items)                       AS total_saves,
      (SELECT COUNT(DISTINCT user_id) FROM wishlist_items)        AS total_shoppers,
      (SELECT COUNT(DISTINCT variant_id) FROM wishlist_items)     AS saved_variants,
      (SELECT COUNT(DISTINCT v.product_id)
         FROM wishlist_items wi
         JOIN product_variants v ON v.id = wi.variant_id)         AS saved_products
  `);

  const row = rows[0];
  return {
    totalSaves: Number(row?.total_saves ?? 0),
    totalShoppers: Number(row?.total_shoppers ?? 0),
    savedVariants: Number(row?.saved_variants ?? 0),
    savedProducts: Number(row?.saved_products ?? 0),
  };
}

/**
 * Ranks products by how many distinct shoppers saved any of their versions.
 *
 * @param {Object} pool - The shared mysql2 pool
 * @returns {Promise<Array>} up to 8 `{ id, code, name, saves, shoppers }` rows, most
 *          shoppers first, ties broken by saves then name
 */
async function fetchTopProducts(p: Awaited<ReturnType<typeof getPool>>) {
  const [rows] = await p.query<TopProductRow[]>(`
    SELECT p.id, p.code, p.name,
           COUNT(*)                     AS saves,
           COUNT(DISTINCT wi.user_id)   AS shoppers
      FROM wishlist_items wi
      JOIN product_variants v ON v.id = wi.variant_id
      JOIN products p         ON p.id = v.product_id
     GROUP BY p.id, p.code, p.name
     ORDER BY shoppers DESC, saves DESC, p.name ASC
     LIMIT 8
  `);

  return rows.map((row) => ({
    id: row.id,
    code: row.code,
    name: row.name,
    saves: Number(row.saves ?? 0),
    shoppers: Number(row.shoppers ?? 0),
  }));
}

/**
 * Ranks versions by how many shoppers saved that exact version.
 *
 * @param {Object} pool - The shared mysql2 pool
 * @returns {Promise<Array>} up to 8 `{ variantId, sku, variantName, productName,
 *          productCode, saves }` rows, most saves first, ties broken by SKU
 */
async function fetchTopVariants(p: Awaited<ReturnType<typeof getPool>>) {
  const [rows] = await p.query<TopVariantRow[]>(`
    SELECT wi.variant_id, v.sku, v.name AS variant_name,
           p.name AS product_name, p.code AS product_code,
           COUNT(*) AS saves
      FROM wishlist_items wi
      JOIN product_variants v ON v.id = wi.variant_id
      JOIN products p         ON p.id = v.product_id
     GROUP BY wi.variant_id, v.sku, v.name, p.name, p.code
     ORDER BY saves DESC, v.sku ASC
     LIMIT 8
  `);

  return rows.map((row) => ({
    variantId: row.variant_id,
    sku: row.sku,
    variantName: row.variant_name,
    productName: row.product_name,
    productCode: row.product_code,
    saves: Number(row.saves ?? 0),
  }));
}

/* ------------------------------------------------------------------ */
/*  GET                                                                */
/* ------------------------------------------------------------------ */

/**
 * Returns save volume over time, store-wide totals and the most-saved products and versions.
 *
 * @async
 * @function GET
 * @description Read-only staff report over `wishlist_items`. One request answers four
 *              questions: how many saves exist, how many shoppers made them, how the saves
 *              spread across the selected range, and which products and versions lead.
 *              Every count is exact - a staff surface never abbreviates - and no shopper
 *              identity leaves the endpoint: each number is an aggregate. `savesInRange` is
 *              the sum of the zero-filled buckets, so it always matches the chart.
 *
 * @param {NextRequest} req - The incoming HTTP request
 *
 * @query {string} [range] - `30d` (daily buckets), `90d` (default, weekly buckets),
 *                           `365d` (monthly buckets) or `lifetime` (monthly, anchored to the
 *                           earliest save); anything else falls back to `90d`
 *
 * @returns {Promise<NextResponse>} JSON response with:
 *   - ok: always `true`
 *   - generatedAt: ISO timestamp of the response
 *   - range: the range actually applied by `parseRange()`
 *   - summary: all-time `totalSaves`, `totalShoppers`, `savedVariants`, `savedProducts`,
 *              plus `savesInRange` for the selected window
 *   - trend: `{ label, count }[]`, zero-filled across the range's buckets
 *   - topProducts: up to 8 `{ id, code, name, saves, shoppers }`, ranked by shoppers
 *   - topVariants: up to 8 `{ variantId, sku, variantName, productName, productCode,
 *     saves }`, ranked by saves
 *
 * @throws {401} Unauthorized - No session, inactive account, or a session without a user id
 * @throws {403} Forbidden - No role, or a role below manager
 * @throws {500} "Internal error" - Database failure
 *
 * @description Workflow:
 *   1. Initialize the manager guard (`requireManager()`: session, active status, role rank)
 *   2. Parse `range` with `parseRange()`; unknown or empty falls back to `90d`
 *   3. Initialize the database pool with `getPool()`
 *   4. Run the four reads in parallel: `fetchSummary()`, `fetchTrend()` over `wi.created_at`
 *      with `COUNT(*)`, `fetchTopProducts()` and `fetchTopVariants()`
 *   5. Sum the trend buckets into `savesInRange`
 *   6. Return 200 with the payload and `Cache-Control: no-store`
 */
export async function GET(req: NextRequest) {
  const guard = await requireManager({
    label: "GET /api/manager/wishlist-trend",
  });
  if (!guard.ok) return guard.response;

  const url = new URL(req.url);
  const range = parseRange(url.searchParams.get("range"));

  try {
    const pool = await getPool();

    const [summary, trend, topProducts, topVariants] = await Promise.all([
      fetchSummary(pool),
      fetchTrend(pool, {
        from: "wishlist_items wi",
        dateColumn: "wi.created_at",
        valueExpr: "COUNT(*)",
        range,
      }),
      fetchTopProducts(pool),
      fetchTopVariants(pool),
    ]);

    const savesInRange = trend.reduce((sum, point) => sum + point.count, 0);

    return NextResponse.json(
      {
        ok: true as const,
        generatedAt: new Date().toISOString(),
        range,
        summary: { ...summary, savesInRange },
        trend,
        topProducts,
        topVariants,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (err) {
    console.error("[manager/wishlist-trend] GET failed:", err);
    return NextResponse.json({ error: "Internal error" }, { status: 500 });
  }
}
