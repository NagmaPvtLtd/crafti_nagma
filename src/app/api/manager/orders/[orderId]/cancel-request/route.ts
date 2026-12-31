import { NextRequest } from "next/server";
import type { PoolConnection, RowDataPacket } from "mysql2/promise";

import { getPool } from "../../../../../../lib/Database/main.db";
import { auditLog } from "../../../../../../services/AuditLog.service";
import { notificationService } from "../../../../../../services/Notification.service";
import type {
  OrderCancelRequestStatus,
  OrderStatus,
  PaymentStatus,
} from "../../../../../../types/Order/Order.types";
import {
  apiError,
  invalidInput,
  noStore,
} from "../../../../../../utils/Api/apiResponse.util";
import { requireManager } from "../../../../../../utils/Auth/Auth.requireRole.util";
import { getCurrentDateTime } from "../../../../../../utils/ValueFetcher/getDateTime.util";
import { CANCEL_REQUEST_ORDER_STATUSES } from "../../../../../../utils/Order/orderStatus.util";
import { paymentLockRetryMinutes } from "../../../../../../utils/Payment/paymentLock.util";
import { voidActivePayments } from "../../../../../../utils/Payment/paymentState.util";
import { releaseRedemption } from "../../../../../../utils/Discount/discountRedemption.util";

interface OrderRow extends RowDataPacket {
  id: string;
  order_number: string;
  user_id: string | null;
  order_status: OrderStatus;
  payment_status: PaymentStatus;
  cancelled_at: string | null;
  payment_lock_until: string | null;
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

function affectedRowsOf(result: unknown): number {
  return typeof result === "object" &&
    result !== null &&
    "affectedRows" in result
    ? Number((result as { affectedRows?: number }).affectedRows ?? 0)
    : 0;
}

/**
 * Approves or rejects the shopper's cancellation request on one order.
 *
 * @async
 * @function PATCH
 * @description Behind the manager guard. Everything runs in one transaction
 *              with the order row locked (`FOR UPDATE`): the order checks, the
 *              pending request check and the request update. `approved` cancels
 *              the order in the same transaction as a manager-side
 *              cancellation: the request row becomes `approved` and
 *              `orders.order_status` becomes `rejected` with `cancelled_at`
 *              and `updated_at` (`cancelled` is reserved for the shopper's
 *              direct cancel). Approval also clears `payment_lock_until` and
 *              marks every active (`created`/`authorized`) Razorpay payment
 *              row `failed` with reason "Order cancellation approved"; captured
 *              and refunded rows are never touched. Approval on an unpaid order
 *              also releases its reserved coupon redemption with reason
 *              "Order cancellation approved" (`releaseRedemption`). While
 *              `orders.payment_lock_until` is in the future, approval is
 *              refused with 409 `PAYMENT_IN_PROGRESS` (`retryAfterMinutes`), so
 *              a live checkout is not closed under the shopper. `rejected`
 *              only closes the request; the order keeps its status, and the
 *              shopper may not ask again for it. Approval with `refund: true`
 *              on an order that was never paid is refused with 409
 *              `ORDER_NOT_PAID`. The request update repeats `status = 'pending'`
 *              and needs one changed row, so two decisions cannot both land.
 *              After commit, it writes an `ORDER_CANCEL_APPROVED` /
 *              `ORDER_CANCEL_REJECTED` audit row and an in-app notification to
 *              the shopper; both failures are logged and never fail the
 *              response.
 *
 * @param {NextRequest} req - The request with a JSON body
 * @param {Object} context - Next.js route context
 * @param {Promise<{ orderId: string }>} context.params - Route parameters
 *
 * @body {string} decision - `approved` or `rejected`
 * @body {boolean} [refund] - Required when approved: `true` marks the order for
 *       a manual UPI refund (`order_refunded = TRUE`), `false` cancels without a refund
 *
 * @returns {Promise<NextResponse>} JSON response with:
 *   - ok: always `true`
 *   - order: `id`, `orderNumber` and the new `orderStatus`
 *   - cancelRequest: `id`, `status` and `decidedAt`
 *   - orderRefunded: whether the order was marked for a manual refund
 *
 * @throws {400} Validation failed - Bad order id, a decision outside the two values,
 *               or an approval without `refund` true/false
 * @throws {401} Unauthorized - No session
 * @throws {403} Forbidden - Role below manager
 * @throws {404} `NOT_FOUND` - No such order
 * @throws {409} `NO_PENDING_REQUEST` - The order has no cancellation request waiting,
 *               or it was answered by another call first
 * @throws {409} `ORDER_FINISHED` - The order is already delivered, cancelled,
 *               or rejected
 * @throws {409} `ORDER_NOT_PAID` - Approval asked for a refund on an order that
 *               was never paid
 * @throws {409} `ORDER_NOT_REQUESTABLE` - The order status is no longer one that
 *               can hold a cancellation request
 * @throws {409} `PAYMENT_IN_PROGRESS` - Approval while `orders.payment_lock_until`
 *               is in the future; body carries `retryAfterMinutes`
 * @throws {500} `SERVER_ERROR` - Database failure while writing
 *
 * @description Workflow:
 *   1. Run `requireManager()`
 *   2. Validate the order id (10–40 chars), `decision` (`approved`/`rejected`)
 *      and the boolean `refund` when approved
 *   3. Initialize the database pool, take a connection and begin a transaction
 *   4. Lock and read the order row with `FOR UPDATE` (including
 *      `payment_lock_until`); answer 404 when missing
 *   5. Refuse an order that is already delivered, cancelled, or rejected
 *   6. Refuse `refund: true` when the order is not paid
 *   7. Refuse a status outside `CANCEL_REQUEST_ORDER_STATUSES`
 *   8. For approval, answer 409 `PAYMENT_IN_PROGRESS` with `retryAfterMinutes`
 *      while `orders.payment_lock_until` is in the future
 *   9. Read the newest pending `order_cancel_requests` row with `FOR UPDATE`;
 *      409 when none
 *   10. Update the request row to `decision` with `decided_by`, `decided_at` and
 *       `updated_at` only while it is still `pending`; roll back with 409
 *       `NO_PENDING_REQUEST` when no row changed
 *   11. When approved, call `cancelOrder()`: set `orders.order_status = 'rejected'`,
 *       `cancelled_at`, `order_refunded`, clear the payment lock, set `updated_at`,
 *       mark active `created`/`authorized` payment rows `failed` with reason
 *       "Order cancellation approved" (`voidActivePayments`) and, for an unpaid
 *       order, release the reserved coupon redemption with the same reason
 *       (`releaseRedemption`); captured rows stay
 *   12. Commit; write the `ORDER_CANCEL_APPROVED` / `ORDER_CANCEL_REJECTED` audit row in a try/catch
 *   13. Create the shopper notification (`cancel_request_approved` or
 *       `cancel_request_rejected`) in a try/catch
 *   14. Return 200 `no-store` with the order, request and refund flag; roll back on error
 *       and release the connection in `finally`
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
      await conn.beginTransaction();

      const [orderRows] = await conn.query<OrderRow[]>(
        `SELECT id, order_number, user_id, order_status, payment_status, cancelled_at,
                DATE_FORMAT(payment_lock_until, '%Y-%m-%d %H:%i:%s') AS payment_lock_until
           FROM orders
          WHERE id = ?
          LIMIT 1
          FOR UPDATE`,
        [orderId],
      );
      const order = orderRows[0];

      if (!order) {
        await conn.rollback();
        return apiError(404, "NOT_FOUND", "Order not found");
      }

      if (
        order.order_status === "cancelled" ||
        order.order_status === "delivered" ||
        order.order_status === "rejected"
      ) {
        await conn.rollback();
        return apiError(
          409,
          "ORDER_FINISHED",
          "This order is already closed",
        );
      }

      /* An unpaid order has nothing to refund; approving it closes it as-is. */
      if (
        decision === "approved" &&
        refund === true &&
        order.payment_status !== "paid"
      ) {
        await conn.rollback();
        return apiError(
          409,
          "ORDER_NOT_PAID",
          "This order was not paid, so there is nothing to refund",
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
        await conn.rollback();
        return apiError(
          409,
          "ORDER_NOT_REQUESTABLE",
          "This order can no longer be cancelled",
        );
      }

      const now = getCurrentDateTime();

      /* A live checkout blocks approval until its lock expires, so the order
         is never closed under a payment that may still complete. */
      if (decision === "approved") {
        const retryAfterMinutes = paymentLockRetryMinutes(
          order.payment_lock_until,
          now,
        );
        if (retryAfterMinutes !== null) {
          await conn.rollback();
          return noStore(
            {
              error: `A payment is in progress for this order. Please try to cancel after ${retryAfterMinutes} minute(s).`,
              code: "PAYMENT_IN_PROGRESS",
              retryAfterMinutes,
            },
            { status: 409 },
          );
        }
      }

      const [requestRows] = await conn.query<PendingRequestRow[]>(
        `SELECT id, reason, created_at
           FROM order_cancel_requests
          WHERE order_id = ? AND status = 'pending'
          ORDER BY created_at DESC, id DESC
          LIMIT 1
          FOR UPDATE`,
        [order.id],
      );
      const request = requestRows[0];

      if (!request) {
        await conn.rollback();
        return apiError(
          409,
          "NO_PENDING_REQUEST",
          "There is no cancellation request waiting on this order",
        );
      }

      const decidedBy = guard.session.user.id ?? null;

      const [requestResult] = await conn.query(
        `UPDATE order_cancel_requests
            SET status = ?, decided_by = ?, decided_at = ?, updated_at = ?
          WHERE id = ? AND status = 'pending'`,
        [decision, decidedBy, now, now, request.id],
      );

      /* Another decision already answered this request. Roll back so nothing
         else from this call lands. */
      if (affectedRowsOf(requestResult) === 0) {
        await conn.rollback();
        return apiError(
          409,
          "NO_PENDING_REQUEST",
          "This cancellation request was already answered",
        );
      }

      let orderStatus: OrderStatus = order.order_status;
      const markRefund = decision === "approved" && refund === true;
      let voidedPayments = 0;

      if (decision === "approved") {
        voidedPayments = await cancelOrder(conn, order, now, markRefund);
        orderStatus = "rejected";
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
            voidedPayments,
          },
        });
      } catch {
        /* audit must never break the response */
      }

      /* The shopper who asked receives the decision. */
      if (order.user_id) {
        const approved = decision === "approved";
        try {
          await notificationService.create(pool, {
            audience: { userId: order.user_id },
            type: approved
              ? "cancel_request_approved"
              : "cancel_request_rejected",
            title: approved
              ? "Cancellation approved"
              : "Cancellation request declined",
            body: approved
              ? markRefund
                ? `Order ${order.order_number} was cancelled. Your refund will be processed.`
                : `Order ${order.order_number} was cancelled without a refund.`
              : `Your cancellation request for order ${order.order_number} was declined.`,
            link: "/dashboard/orders",
            metadata: {
              orderId: order.id,
              orderNumber: order.order_number,
              decision,
              refund: markRefund,
            },
          });
        } catch (err) {
          /* a notification failure must never break the decision response */
          console.error(
            "[MANAGER ORDER CANCEL REQUEST - PATCH] notification failed:",
            err,
          );
        }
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
      try {
        await conn.rollback();
      } catch {
        /* the transaction may already be closed */
      }
      throw err;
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
 * Moves one order to `rejected` — the manager-side cancellation status — voids
 * in-flight payment attempts and releases the reserved coupon redemption for an
 * unpaid order.
 *
 * @param {PoolConnection} conn - The open transaction (order row locked)
 * @param {OrderRow} order - The locked order row
 * @param {string} now - Timestamp for `updated_at`
 * @param {boolean} markRefund - Whether the order moves to the refund page
 * @returns {Promise<number>} How many active payment rows were marked `failed`
 */
async function cancelOrder(
  conn: PoolConnection,
  order: OrderRow,
  now: string,
  markRefund: boolean,
): Promise<number> {
  await conn.query(
    `UPDATE orders
        SET order_status = 'rejected',
            cancelled_at = ?,
            order_refunded = ?,
            payment_lock_until = NULL,
            updated_at = ?
      WHERE id = ?`,
    [order.cancelled_at ?? now, markRefund, now, order.id],
  );

  const voided = await voidActivePayments(
    conn,
    order.id,
    "Order cancellation approved",
    now,
  );

  if (order.payment_status !== "paid" && order.payment_status !== "refunded") {
    await releaseRedemption(conn, {
      orderId: order.id,
      reason: "Order cancellation approved",
      now,
    });
  }

  return voided;
}
