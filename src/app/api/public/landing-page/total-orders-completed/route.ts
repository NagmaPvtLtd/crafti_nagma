import { NextResponse } from "next/server";
import type { RowDataPacket } from "mysql2/promise";

import { getPool } from "../../../../../lib/Database/main.db";
import GlobalValues from "../../../../../services/GlobalValues.service";
import type { CompletedOrdersCountResponse } from "../../../../../types/Order.types";

interface CompletedCountRow extends RowDataPacket {
  completed: number | string;
}

/* The landing page reads this on every visit, and a freshly delivered order
   must be visible immediately; never let the route be prerendered or cached. */
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Public number of completed orders, used by the landing page and the About
 * stats as the store's happy-customer figure.
 *
 * @async
 * @function GET
 * @description Public route with no auth check. The figure is two numbers
 *              added together:
 *
 *              1. Orders whose `order_status` is `delivered` AND whose
 *                 `payment_status` is `paid` — the only state that means a
 *                 purchase actually finished, counted from the `orders` table.
 *              2. Sales that happened outside the website, read from
 *                 `global_values` by `GlobalValues.getOfflineOrdersCount()`
 *                 (`OFFLINE_ORDERS_COUNT`, a number key). A missing, inactive
 *                 or non-numeric value contributes 0 instead of failing the
 *                 request, so the route keeps answering when the row has not
 *                 been created yet.
 *
 *              Nothing is hard coded here: changing the offline figure in the
 *              manager changes this response on its next call. The response is
 *              never cached, so a just-delivered order shows up on the next
 *              landing-page load.
 *
 *              Keep the `{ ok, count }` shape stable — the landing hero, the
 *              stat strip and the About page all read `count` and animate up to
 *              it (`useHappyCustomers` / `AnimatedCount`).
 *
 *              A shopper with several delivered orders currently counts once per
 *              order; `COUNT(DISTINCT user_id)` would count them once. Left
 *              as-is so the public figure tracks delivered orders, which is what
 *              "happy customers" celebrates.
 *
 * @returns {Promise<NextResponse>} JSON response with `ok: true` and `count`
 *
 * @throws {500} "Could not load the completed orders count" - database failure
 *
 * @description Workflow:
 *   1. Initialize the database pool
 *   2. Count the `orders` rows whose `order_status` is `delivered`
 *   3. Coerce the `COUNT(*)` string with `Number()` and clamp it to a non-negative integer
 *   4. Add `GlobalValues.getOfflineOrdersCount()` (the default `0` when missing)
 *   5. Return 200 with `ok` and `count`, `Cache-Control: no-store`
 *   6. Answer 500 "Could not load the completed orders count" when the query throws
 */
export async function GET() {
  try {
    const pool = await getPool();
    const [rows] = await pool.query<CompletedCountRow[]>(
      "SELECT COUNT(*) AS completed FROM orders WHERE order_status = 'delivered' AND payment_status = 'paid'",
    );

    const parsed = Number(rows[0]?.completed ?? 0);
    let count = Number.isFinite(parsed) ? Math.max(0, Math.trunc(parsed)) : 0;

    /* Sales outside the website. `OFFLINE_ORDERS_COUNT` is a number key in
       `GLOBAL_VALUE_DEFINITIONS`; the service converts the stored text to a
       number and returns the default `0` when the row is missing, inactive or
       not numeric. A missing row is created inactive with value `0` by the
       service (no owner columns), so a manager can turn it on later. */
    const offline = await GlobalValues.getOfflineOrdersCount({ pool });
    count += Math.max(0, Math.trunc(offline));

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
