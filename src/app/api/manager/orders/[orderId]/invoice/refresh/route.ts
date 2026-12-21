import type { RowDataPacket } from "mysql2/promise";

import { getPool } from "../../../../../../../lib/Database/main.db";
import type { PaymentStatus } from "../../../../../../../types/Order/Order.types";
import { apiError, noStore } from "../../../../../../../utils/Api/apiResponse.util";
import { requireManager } from "../../../../../../../utils/Auth/Auth.requireRole.util";
import { regenerateOrderInvoice } from "../../../../../../../utils/Invoice/invoiceRefresh.util";

interface OrderRow extends RowDataPacket {
  id: string;
  payment_status: PaymentStatus;
}

/**
 * Deletes and regenerates one order's invoice for staff.
 *
 * @async
 * @function POST
 * @description Behind the manager guard. Finds the stored invoice for the
 *              order (if any), deletes its ImageKit file and database row,
 *              removes any pending/processing invoice job for it, then queues
 *              a fresh invoice job and runs one worker pass. Works whether or
 *              not an invoice currently exists.
 *
 * @param {Object} context - Next.js route context
 * @param {Promise<{ orderId: string }>} context.params - Route parameters
 *              (`orderId` trimmed to 10-40 characters)
 *
 * @returns {Promise<NextResponse>} JSON response with:
 *   - ok: always `true`
 *   - hasInvoice: whether the regenerated invoice exists after the worker pass
 *
 * @throws {400} `INVALID_INPUT` - `orderId` is shorter than 10 or longer than 40 characters
 * @throws {401} Unauthorized - no active session or no session user id
 * @throws {403} Forbidden - role below manager or inactive account
 * @throws {404} `NOT_FOUND` - no order with this id exists
 * @throws {409} `ORDER_NOT_PAID` - the order is not paid or refunded
 * @throws {500} `SERVER_ERROR` - database, ImageKit or queue failure
 */
export async function POST(
  _req: Request,
  context: { params: Promise<{ orderId: string }> },
) {
  const guard = await requireManager({
    label: "POST /api/manager/orders/[orderId]/invoice/refresh",
  });
  if (!guard.ok) return guard.response;

  const { orderId: rawOrderId } = await context.params;
  const orderId = rawOrderId.trim();

  if (orderId.length < 10 || orderId.length > 40) {
    return apiError(400, "INVALID_INPUT", "A valid order id is required");
  }

  try {
    const pool = await getPool();
    const [orderRows] = await pool.query<OrderRow[]>(
      `SELECT id, payment_status
         FROM orders
        WHERE id = ?
        LIMIT 1`,
      [orderId],
    );
    const order = orderRows[0];

    if (!order) {
      return apiError(404, "NOT_FOUND", "Order not found");
    }

    if (order.payment_status !== "paid" && order.payment_status !== "refunded") {
      return apiError(
        409,
        "ORDER_NOT_PAID",
        "An invoice can only be generated for a paid order",
      );
    }

    const result = await regenerateOrderInvoice(
      pool,
      orderId,
      guard.session.user.id ?? null,
    );

    return noStore({ ok: true, hasInvoice: result.invoiceReady });
  } catch (err) {
    console.error("[MANAGER ORDER INVOICE REFRESH - POST]", err);
    return apiError(500, "SERVER_ERROR", "Could not regenerate the invoice");
  }
}
