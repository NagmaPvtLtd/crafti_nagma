import { NextRequest } from "next/server";

import { getPool } from "../../../../../lib/Database/main.db";
import {
  apiError,
  invalidInput,
  noStore,
} from "../../../../../utils/Api/apiResponse.util";
import { requireManager } from "../../../../../utils/Auth/Auth.requireRole.util";
import { loadDiscountStats } from "../../../../../utils/Discount/discountReport.util";
import { discountReportQuerySchema } from "../../../../../utils/zod/discount/discount.zod";

/**
 * Returns redemption statistics per discount coupon for an optional date range.
 *
 * @async
 * @function GET
 * @description Aggregates the `discount_redemptions` rows with status `redeemed` per coupon
 *              through `loadDiscountStats`, optionally restricted to one coupon id and a
 *              `created_at` date range in UTC. Each row carries its coupon rule, use count,
 *              unique shoppers and the discount/gross/net amounts in paise; `totals` sums
 *              those amounts across all returned rows. Read-only: no writes, no
 *              transaction.
 *
 * @param {NextRequest} req - The incoming HTTP request with query parameters
 * @query {string} [discountId] - Restrict to one coupon id (10-40 chars)
 * @query {string} [from] - Start date "YYYY-MM-DD", inclusive from 00:00:00 UTC
 * @query {string} [to] - End date "YYYY-MM-DD", inclusive through the end of that day; must be on or after `from`
 *
 * @returns {Promise<NextResponse>} `no-store` JSON response with:
 *   - ok: always `true`
 *   - generatedAt: ISO timestamp of the response
 *   - query: the applied `discountId`, `from` and `to` (`null` when omitted)
 *   - stats: per coupon `discountId`, `code`, `appliesTo`, `valueType`, `value`,
 *     `maxDiscountPaise`, `isActive`, `totalUses`, `uniqueUsers`,
 *     `totalDiscountGivenPaise`, `grossAmountPaise` and `netAmountPaise`
 *   - totals: `totalUses`, `totalDiscountGivenPaise`, `grossAmountPaise` and `netAmountPaise`
 *
 * @throws {400} Validation error - a query value is invalid, or `to` is before `from`
 * @throws {401} Unauthorized - no session
 * @throws {401} Your session is no longer active. Please sign in again. - revoked or expired session
 * @throws {403} Forbidden - role below manager
 * @throws {403} Account is not active - banned or suspended account
 * @throws {500} Could not load discount reports - a database query failed
 *
 * @description Workflow:
 *   1. Initialize server and database connection
 *   2. Require a manager and return the guard response when it fails
 *   3. Read `discountId`, `from` and `to` from the URL and validate them with
 *      `discountReportQuerySchema`
 *   4. Return 400 when `to` is before `from`
 *   5. Open a connection and load the stats with `loadDiscountStats` (joins only `redeemed`
 *      redemptions, groups per coupon, filters the `created_at` range)
 *   6. Return 200 `no-store` response with `ok`, `generatedAt`, `query`, `stats` and `totals`
 *   7. Release the connection in `finally`
 */
export async function GET(req: NextRequest) {
  const guard = await requireManager({
    label: "GET /api/manager/discounts/reports",
  });
  if (!guard.ok) return guard.response;

  const url = new URL(req.url);
  const discountIdRaw = (url.searchParams.get("discountId") ?? "").trim();
  const fromRaw = (url.searchParams.get("from") ?? "").trim();
  const toRaw = (url.searchParams.get("to") ?? "").trim();

  const parsed = discountReportQuerySchema.safeParse({
    ...(discountIdRaw ? { discountId: discountIdRaw } : {}),
    ...(fromRaw ? { from: fromRaw } : {}),
    ...(toRaw ? { to: toRaw } : {}),
  });
  if (!parsed.success) {
    return invalidInput(parsed.error.flatten().fieldErrors);
  }

  const { discountId, from, to } = parsed.data;
  if (from && to && to < from) {
    return invalidInput({ to: ["The end date must be on or after the start date"] });
  }

  let conn;
  try {
    const pool = await getPool();
    conn = await pool.getConnection();
    const { stats, totals } = await loadDiscountStats(conn, {
      discountId: discountId ?? null,
      from: from ?? null,
      to: to ?? null,
    });

    return noStore({
      ok: true,
      generatedAt: new Date().toISOString(),
      query: {
        discountId: discountId ?? null,
        from: from ?? null,
        to: to ?? null,
      },
      stats,
      totals,
    });
  } catch (err) {
    console.error("[ADMIN DISCOUNT REPORTS - GET]", err);
    return apiError(500, "SERVER_ERROR", "Could not load discount reports");
  } finally {
    conn?.release();
  }
}
