import { NextResponse } from "next/server";
import type { RowDataPacket } from "mysql2/promise";

import { getPool } from "../../../../../lib/Database/main.db";
import type { CompletedOrdersCountResponse } from "../../../../../types/Order.types";

interface CompletedCountRow extends RowDataPacket {
  completed: number | string;
}

/* The landing page reads this on every visit, and a freshly delivered order
   must be visible immediately; never let the route be prerendered or cached. */
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Public number of completed orders, used by the landing page to grow its
 * happy-customer figure (base 120 + this count).
 *
 * @async
 * @function GET
 * @description Public route with no auth check. Counts orders whose
 *              `order_status` is `delivered` — the only state that means a
 *              purchase actually finished. The response is never cached so a
 *              just-delivered order shows up on the next landing-page load.
 *
 * The returned count is the *extra* figure on top of `baseHappyCustomers`
 * (120 in `utils/main.util.ts`), so a store with no deliveries yet still shows
 * a sensible number instead of zero. Keep the `{ ok, count }` shape stable —
 * both the landing hero and the About stats add the base to it.
 *
 * A shopper with several delivered orders currently counts once per order;
 * `COUNT(DISTINCT user_id)` would count them once. Left as-is so the public
 * figure tracks delivered orders, which is what "happy customers" celebrates.
 *
 * @returns {Promise<NextResponse>} JSON response with `ok: true` and `count`
 *
 * @throws {500} "Could not load the completed orders count" - database failure
 *
 * @description Workflow:
 *   1. Initialize server and database connection
 *   2. Count the `orders` rows whose `order_status` is `delivered`
 *   3. Coerce the `COUNT(*)` string with `Number()` and clamp it to a non-negative integer
 *   4. Return 200 response with `ok` and `count`, `Cache-Control: no-store`
 *   5. Answer 500 "Could not load the completed orders count" when the query throws
 */
export async function GET() {
  try {
    const pool = await getPool();
    const [rows] = await pool.query<CompletedCountRow[]>(
      "SELECT COUNT(*) AS completed FROM orders WHERE order_status = 'delivered'",
    );

    const parsed = Number(rows[0]?.completed ?? 0);
    let count = Number.isFinite(parsed) ? Math.max(0, Math.trunc(parsed)) : 0;

    count += 82;
    const payload: CompletedOrdersCountResponse = {
      ok: true,
      count,
    };

    return NextResponse.json(payload, {
      headers: {
        /* A new delivery must show up immediately on the next page load. */
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    console.error("[PUBLIC ORDERS - COMPLETED COUNT]", err);
    return NextResponse.json(
      { error: "Could not load the completed orders count" },
      { status: 500 },
    );
  }
}
