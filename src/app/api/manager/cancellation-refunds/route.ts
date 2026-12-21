import { getPool } from "../../../../lib/Database/main.db";
import { apiError, noStore } from "../../../../utils/Api/apiResponse.util";
import { requireManager } from "../../../../utils/Auth/Auth.requireRole.util";
import { loadRefundOrders } from "../../../../utils/Order/orders.util";

/**
 * Lists cancelled or rejected paid orders that are marked for a manual UPI refund.
 *
 * @async
 * @function GET
 * @description Behind the manager guard. Reuses the store order card loader,
 *              filtered to `orders.order_refunded = TRUE`.
 *
 * @returns {Promise<NextResponse>} `no-store` JSON response with `{ ok, orders }`
 *
 * @throws {401} Unauthorized - No session, inactive account, or no session id
 * @throws {403} Forbidden - Role below manager
 * @throws {500} `SERVER_ERROR` - Database failure while reading the order tables
 *
 * @description Workflow:
 *   1. Run `requireManager()`
 *   2. Initialize the database pool and take a connection
 *   3. Call `loadRefundOrders(conn)` for orders marked `order_refunded = TRUE`
 *   4. Return 200 `no-store` with `{ ok, orders }`
 *   5. Answer 500 `SERVER_ERROR` on a read failure and release the connection in
 *      `finally`
 */
export async function GET() {
  const guard = await requireManager({
    label: "GET /api/manager/cancellation-refunds",
    forbiddenMessage: "Only staff can see cancellation refunds",
  });
  if (!guard.ok) return guard.response;

  const pool = await getPool();
  const conn = await pool.getConnection();

  try {
    const payload = await loadRefundOrders(conn);
    return noStore(payload);
  } catch (err) {
    console.error("[MANAGER CANCELLATION REFUNDS - GET]", err);
    return apiError(500, "SERVER_ERROR", "Could not load cancellation refunds");
  } finally {
    conn.release();
  }
}
