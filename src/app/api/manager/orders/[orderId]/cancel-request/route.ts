import { NextRequest } from "next/server";
import type { PoolConnection, RowDataPacket } from "mysql2/promise";

import { getPool } from "../../../../../../lib/Database/main.db";
import { auditLog } from "../../../../../../services/AuditLog.service";
import type {
  OrderCancelRequestStatus,
  OrderStatus,
} from "../../../../../../types/Order/Order.types";
import {
  apiError,
  invalidInput,
  noStore,
} from "../../../../../../utils/Api/apiResponse.util";
import { requireManager } from "../../../../../../utils/Auth/Auth.requireRole.util";
import { getCurrentDateTime } from "../../../../../../utils/ValueFetcher/getDateTime.util";
import { CANCEL_REQUEST_ORDER_STATUSES } from "../../../../../../utils/Order/orderStatus.util";

interface OrderRow extends RowDataPacket {
  id: string;
  order_number: string;
  order_status: OrderStatus;
  cancelled_at: string | null;
}

interface PendingRequestRow extends RowDataPacket {
  id: string;
  reason: string | null;
  created_at: string;
}

type Decision = "approved" | "rejected";

function isDecision(value: unknown): value is Decision {
  return value === "approved" || value === "rejected";
}

/**
 * Approves or rejects the shopper's cancellation request on one order.
 *
 * @async
 * @function PATCH
 * @description Behind the manager guard. `approved` cancels the order in the
 *              same transaction: the request row becomes `approved` and
 *              `orders.order_status` becomes `cancelled` with `cancelled_at`
 *              and `updated_at`. `rejected` only closes the request; the order
 *              keeps its status, and the shopper may not ask again for it.
 *              A rejection is written after the order was read, so a stale
 *              decision on an order that is already cancelled or delivered is
 *              refused.
 *
 * @param {NextRequest} req - The request with a JSON body
 * @param {Object} context - Next.js route context
 * @param {Promise<{ orderId: string }>} context.params - Route parameters
 *
 * @body {string} decision - `approved` or `rejected`
 * @body {boolean} [refund] - Required when approved: `true` marks the order for
 *       a manual UPI refund (`order_refunded = TRUE`), `false` cancels without a refund
 *
 * @returns {Promise<NextResponse>} `{ ok: true, order: { id, orderNumber,
 *          orderStatus }, cancelRequest: { id, status, decidedAt },
 *          orderRefunded }` with `Cache-Control: no-store`
 *
 * @throws {400} Validation failed - Bad order id, a decision outside the two values,
 *               or an approval without `refund` true/false
 * @throws {401} Unauthorized - No session
 * @throws {403} Forbidden - Role below manager
 * @throws {404} `NOT_FOUND` - No such order
 * @throws {409} `NO_PENDING_REQUEST` - The order has no cancellation request waiting
 * @throws {409} `ORDER_FINISHED` - The order is already delivered or cancelled
 * @throws {500} `SERVER_ERROR` - Database failure while writing
 *
 * @description Workflow:
 *   1. Run `requireManager()`
 *   2. Validate the order id and the decision
 *   3. Read the order and its pending request; 404 / 409 when either is missing
 *   4. Refuse an order that is already delivered or cancelled
 *   5. In one transaction: close the request, and cancel the order when approved
 *   6. Write the audit entry
 *   7. Return the new order status and request status
 */
export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ orderId: string }> },
) {
  const guard = await requireManager({
    label: "PATCH /api/manager/orders/[orderId]/cancel-request",
    forbiddenMessage: "Only staff can answer a cancellation request",
  });
  if (!guard.ok) return guard.response;

  const { orderId: rawOrderId } = await context.params;
  const orderId = rawOrderId.trim();

  if (orderId.length < 10 || orderId.length > 40) {
    return invalidInput({ orderId: ["A valid order id is required"] });
  }

      const body = await req.json().catch(() => null);
    const decision = (body as { decision?: unknown } | null)?.decision;
    const refund = (body as { refund?: unknown } | null)?.refund;

  if (!isDecision(decision)) {
    return invalidInput({
      decision: ["Send `approved` or `rejected`"],
    });
  }

  if (decision === "approved" && typeof refund !== "boolean") {
    return invalidInput({
      refund: ["Send `true` to refund or `false` to cancel without refunding"],
    });
  }

  try {
    const pool = await getPool();
    const conn = await pool.getConnection();

    try {
      const [orderRows] = await conn.query<OrderRow[]>(
        `SELECT id, order_number, order_status, cancelled_at
           FROM orders
          WHERE id = ?
          LIMIT 1`,
        [orderId],
      );
      const order = orderRows[0];

      if (!order) {
        return apiError(404, "NOT_FOUND", "Order not found");
      }

      if (
        order.order_status === "cancelled" ||
        order.order_status === "delivered"
      ) {
        return apiError(
          409,
          "ORDER_FINISHED",
          "This order is already closed",
        );
      }

      /* A cancel request only makes sense while the studio is still working on
         the order. If the status slipped to `pending` or another non-requestable
         value, the request is stale and cannot be decided here. */
      if (
        !(CANCEL_REQUEST_ORDER_STATUSES as readonly OrderStatus[]).includes(
          order.order_status,
        )
      ) {
        return apiError(
          409,
          "ORDER_NOT_REQUESTABLE",
          "This order can no longer be cancelled",
        );
      }

      const [requestRows] = await conn.query<PendingRequestRow[]>(
        `SELECT id, reason, created_at
           FROM order_cancel_requests
          WHERE order_id = ? AND status = 'pending'
          ORDER BY created_at DESC, id DESC
          LIMIT 1`,
        [order.id],
      );
      const request = requestRows[0];

      if (!request) {
        return apiError(
          409,
          "NO_PENDING_REQUEST",
          "There is no cancellation request waiting on this order",
        );
      }

      await conn.beginTransaction();

      try {
        const now = getCurrentDateTime();
        const decidedBy = guard.session.user.id ?? null;

        await conn.execute(
          `UPDATE order_cancel_requests
              SET status = ?, decided_by = ?, decided_at = ?, updated_at = ?
            WHERE id = ? AND status = 'pending'`,
          [decision, decidedBy, now, now, request.id],
        );

        let orderStatus: OrderStatus = order.order_status;
        const markRefund = decision === "approved" && refund === true;

        if (decision === "approved") {
          await cancelOrder(conn, order, now, markRefund);
          orderStatus = "cancelled";
        }

        await conn.commit();

        try {
          await auditLog.log(pool, {
            userId: decidedBy,
            action:
              decision === "approved"
                ? "ORDER_CANCEL_APPROVED"
                : "ORDER_CANCEL_REJECTED",
            entityType: "ORDER",
            entityId: order.id,
            description:
              decision === "approved"
                ? `Approved cancellation of order ${order.order_number}`
                : `Rejected cancellation of order ${order.order_number}`,
            metadata: {
              requestId: request.id,
              orderNumber: order.order_number,
              from: order.order_status,
              to: orderStatus,
              refund: markRefund,
            },
          });
        } catch {
          /* audit must never break the response */
        }

        return noStore({
          ok: true,
          order: {
            id: order.id,
            orderNumber: order.order_number,
            orderStatus,
          },
          cancelRequest: {
            id: request.id,
            status: decision as OrderCancelRequestStatus,
            decidedAt: now,
          },
          orderRefunded: markRefund,
        });
      } catch (err) {
        await conn.rollback();
        throw err;
      }
    } finally {
      conn.release();
    }
  } catch (err) {
    console.error("[MANAGER ORDER CANCEL REQUEST - PATCH]", err);
    return apiError(
      500,
      "SERVER_ERROR",
      "Could not save the cancellation decision",
    );
  }
}

/**
 * Moves one order to `cancelled`.
 *
 * @param {PoolConnection} conn - The open transaction
 * @param {OrderRow} order - The order as it was read
 * @param {string} now - Timestamp for `updated_at`
 * @returns {Promise<void>}
 */
async function cancelOrder(
  conn: PoolConnection,
  order: OrderRow,
  now: string,
  markRefund: boolean,
): Promise<void> {
  await conn.query(
    `UPDATE orders
        SET order_status = 'cancelled',
            cancelled_at = ?,
            order_refunded = ?,
            payment_lock_until = NULL,
            updated_at = ?
      WHERE id = ?`,
    [order.cancelled_at ?? now, markRefund, now, order.id],
  );
}
