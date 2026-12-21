import { getPool } from "../../../../lib/Database/main.db";
import { requireManager } from "../../../../utils/Auth/Auth.requireRole.util";
import { apiError, noStore } from "../../../../utils/Api/apiResponse.util";
import { loadStoreOrders } from "../../../../utils/Order/orders.util";

/**
 * Lists every order in the store, newest first, with its lines.
 *
 * @async
 * @function GET
 * @description Reads the whole `orders` table behind the manager guard, so a
 *              manager, admin or super admin can work the queue. It uses the
 *              same loader as the shopper order list, without the user filter,
 *              so the card layout is identical: a live product supplies its
 *              name and photo, and a deleted or switched-off one falls back to
 *              the snapshot stored on the order. Each order carries the same
 *              `invoice` block: `totalBeforeFee` is `itemsSubTotal +
 *              deliveryCharges - discount + extraCharges`, `extraCharges` is
 *              the sum of each line's one-time personalization charge,
 *              `razorpayFee` is charged on `totalBeforeFee`, and the payable
 *              amount is `grandTotalFeeIncluded`. Items carry
 *              `personalizationData` and `extraCharges`.
 *
 * @returns {Promise<NextResponse>} `no-store` JSON response with:
 *   - ok: always `true`
 *   - orders: newest first; each has `id`, `orderNumber`, `placedAt`,
 *             `orderStatus`, `paymentStatus`, `itemsSubTotal`, `totalBeforeFee`,
 *             `grandTotalFeeIncluded`, `invoice` (`itemsSubTotal`,
 *             `deliveryCharges`, `discount`, `extraCharges`, `razorpayFee`,
 *             `totalBeforeFee`, `grandTotalFeeIncluded`), `itemCount`,
 *             `quantity`, `shipping`, `cancelRequest` (the newest
 *             `order_cancel_requests` row, `null` when the shopper never asked)
 *             and `items`
 *
 * @throws {401} Unauthorized - No session, inactive account, or no session id
 * @throws {403} Forbidden - Role below manager
 * @throws {500} `SERVER_ERROR` - Database failure while reading the order tables
 *
 * @description Workflow:
 *   1. Authenticate the request with `requireManager()` and return the guard response on failure
 *   2. Initialize the database pool with `getPool()` and take a connection
 *   3. Load every order and its lines with `loadStoreOrders(conn)`
 *   4. Return a 200 `no-store` response with `{ ok, orders }`
 *   5. Release the connection in `finally`
 */
export async function GET() {
  const guard = await requireManager({
    label: "GET /api/manager/orders",
    forbiddenMessage: "Only staff can see the order queue",
  });
  if (!guard.ok) return guard.response;

  const pool = await getPool();
  const conn = await pool.getConnection();

  try {
    const payload = await loadStoreOrders(conn);
    return noStore(payload);
  } catch (err) {
    console.error("[MANAGER ORDERS - GET]", err);
    return apiError(500, "SERVER_ERROR", "Could not load the orders");
  } finally {
    conn.release();
  }
}
