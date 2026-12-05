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
 * TODO(orders): the orders API / checkout is not built yet, so this stays at 0
 * until real rows exist. When the orders module ships, revisit what "completed"
 * means for the public counter and whether a shopper with several orders should
 * count once (`COUNT(DISTINCT user_id)`) instead of one per order. Keep the
 * `{ ok, count }` shape stable — the landing page adds `baseHappyCustomers`.
 *
 * @returns {Promise<NextResponse>} JSON response with `ok: true` and `count`
 *
 * @throws {500} "Could not load the completed orders count" - database failure
 */
export async function GET() {
  try {
    const pool = await getPool();
    const [rows] = await pool.query<CompletedCountRow[]>(
      "SELECT COUNT(*) AS completed FROM orders WHERE order_status = 'delivered'",
    );

    const parsed = Number(rows[0]?.completed ?? 0);
    const count = Number.isFinite(parsed) ? Math.max(0, Math.trunc(parsed)) : 0;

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
