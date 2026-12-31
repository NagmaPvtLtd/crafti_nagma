import { NextRequest } from "next/server";
import type { RowDataPacket } from "mysql2/promise";

import { getPool } from "../../../../../../lib/Database/main.db";
import { auditLog } from "../../../../../../services/AuditLog.service";
import type {
  OrderCancelRequestStatus,
  OrderStatus,
  PaymentStatus,
} from "../../../../../../types/Order/Order.types";
import {
  apiError,
  noStore,
} from "../../../../../../utils/Api/apiResponse.util";
import { requireAuth } from "../../../../../../utils/Auth/Auth.requireRole.util";
import { generateULID } from "../../../../../../utils/generateULID.util";
import {
  ACTIVE_ORDER_STATUSES,
  CANCEL_REQUEST_ORDER_STATUSES,
} from "../../../../../../utils/Order/orderStatus.util";
import { getCurrentDateTime } from "../../../../../../utils/ValueFetcher/getDateTime.util";
import { paymentLockRetryMinutes } from "../../../../../../utils/Payment/paymentLock.util";
import { voidActivePayments } from "../../../../../../utils/Payment/paymentState.util";
import { releaseRedemption } from "../../../../../../utils/Discount/discountRedemption.util";

interface OwnOrderRow extends RowDataPacket {
  id: string;
  order_number: string;
  order_status: OrderStatus;
  payment_status: PaymentStatus;
  payment_lock_until?: string | null;
}

interface OpenRequestRow extends RowDataPacket {
  id: string;
  status: OrderCancelRequestStatus;
}

type CancelAction = "cancel" | "request";

const REASON_MAX = 500;

/** True for a status where the studio has the order in hand. */
function needsApproval(status: OrderStatus): boolean {
  return (CANCEL_REQUEST_ORDER_STATUSES as readonly OrderStatus[]).includes(
    status,
  );
}

function isCancelAction(value: unknown): value is CancelAction {
  return value === "cancel" || value === "request";
}

/**
 * Shopper-facing reason a direct cancel was refused after the studio moved the
 * order on. Names the real status so a stale page learns why it stopped.
 */
function directCancelRefusedMessage(status: OrderStatus): string {
  switch (status) {
    case "accepted":
      return "This order has already been accepted by the studio. Please request a cancellation instead.";
    case "crafting_in_progress":
      return "This order is already being crafted. Please request a cancellation instead.";
    case "slight_delay":
      return "This order is already in progress. Please request a cancellation instead.";
    case "almost_done":
      return "This order is almost done. Please request a cancellation instead.";
    case "shipped":
      return "This order has already been shipped. Please request a cancellation instead.";
    default:
      return "This order can no longer be cancelled directly. Please request a cancellation instead.";
  }
}

/** 409 that also carries the live statuses, so a stale card can refresh itself. */
function orderConflict(
  code: string,
  message: string,
  order: Pick<OwnOrderRow, "order_status" | "payment_status">,
) {
  return noStore(
    {
      error: message,
      code,
      orderStatus: order.order_status,
      paymentStatus: order.payment_status,
    },
    { status: 409 },
  );
}

/**
 * Cancels a pending order, or asks the studio to cancel a started one.
 *
 * @async
 * @function POST
 * @description One entry point for the shopper. The live
 *              `orders.order_status` decides the path, never the page the
 *              shopper is looking at: a `pending` unpaid order is cancelled on
 *              the spot: its status becomes `cancelled` with `cancelled_at`
 *              and `updated_at`, its payment lock is cleared, active
 *              `created`/`authorized` payment rows become `failed`, any open
 *              cancellation request is closed as `approved`, the reserved coupon
 *              redemption is released with reason "Order cancelled by shopper"
 *              (`releaseRedemption`), and an `ORDER_CANCELLED` audit entry is
 *              written. A live payment lock
 *              (`orders.payment_lock_until` in the future) refuses a direct
 *              cancel with 409 `PAYMENT_IN_PROGRESS` and `retryAfterMinutes`,
 *              so a checkout still open is never closed under the shopper.
 *              Once the studio
 *              accepts the order (`accepted`, `crafting_in_progress`,
 *              `slight_delay`, `almost_done`, `shipped`), the shopper can no
 *              longer cancel directly: a `cancel` action answers 409
 *              `ORDER_NOT_PENDING` with the live status and a message naming it.
 *              A `request` action stores one `order_cancel_requests` row as
 *              `pending` and leaves the order untouched; a manager approves or
 *              rejects it from the staff orders page. Manager approval closes
 *              the order as `rejected`, while this route's direct cancel writes
 *              `cancelled`. A shopper may hold one open request per order, and a
 *              rejected request ends the matter: they cannot ask again. When
 *              `action` is omitted, a pending order takes the direct path, a
 *              paid order takes the request path, and any other order is
 *              refused as a direct-cancel attempt.
 *
 * @param {NextRequest} req - The request with an optional JSON body
 * @param {Object} context - Next.js route context
 * @param {Promise<{ orderId: string }>} context.params - Route parameters
 *
 * @body {string} [action] - `"cancel"` to cancel directly (only while pending)
 *       or `"request"` to ask the studio to cancel a started order
 * @body {string} [reason] - Why the shopper wants to cancel; at most 500
 *       characters. Only used for a started order.
 *
 * @returns {Promise<NextResponse>} For a pending order:
 *          `{ ok: true, order: { id, orderNumber, orderStatus } }`.
 *          For a started order:
 *          `{ ok: true, cancelRequest: { id, status, reason, requestedAt,
 *          decidedAt } }` with status 201. Both carry `Cache-Control: no-store`.
 *
 * @throws {400} `INVALID_INPUT` - Bad order id, unknown action, or a reason over
 *               500 characters
 * @throws {401} Unauthorized - No session, inactive account, or no session id
 * @throws {404} `NOT_FOUND` - No order with this id for this shopper
 * @throws {409} `ORDER_NOT_PENDING` - Direct cancel was attempted, but the
 *               order is accepted or further along; the response carries
 *               `orderStatus` and `paymentStatus`
 * @throws {409} `PAYMENT_IN_PROGRESS` - Direct cancel while the payment lock is
 *               in the future; body carries `retryAfterMinutes`, `orderStatus`
 *               and `paymentStatus`
 * @throws {409} `ORDER_NOT_REQUESTABLE` - The order is delivered, cancelled,
 *               rejected, paid while still pending, or already has an approved
 *               request
 * @throws {409} `ORDER_NOT_CANCELLABLE` - The pending order changed before the
 *               direct cancel update landed
 * @throws {409} `REQUEST_ALREADY_OPEN` - A request is already waiting for an
 *               answer
 * @throws {409} `REQUEST_ALREADY_REJECTED` - The studio already said no
 * @throws {500} `SERVER_ERROR` - Database failure while reading or writing
 *
 * @description Workflow:
 *   1. Run `requireAuth()` and read the trusted user id
 *   2. Validate the order id (10–40 chars), the optional action and the
 *      optional reason (text, max 500 chars, trimmed to `null` when empty)
 *   3. Initialize the database pool and read the live order row for this user;
 *      answer 404 when missing
 *   4. Refuse a delivered, cancelled, or rejected order with
 *      `ORDER_NOT_REQUESTABLE` and the live statuses
 *   5. For a pending unpaid order, open a transaction, lock the order row with
 *      `FOR UPDATE` (including `payment_lock_until`) and re-check status and
 *      payment status inside the lock
 *   6. Refuse with 409 `PAYMENT_IN_PROGRESS` (`retryAfterMinutes`) while the
 *      payment lock is in the future, or with `ORDER_NOT_PENDING` /
 *      `ORDER_NOT_REQUESTABLE` when the order moved on
 *   7. Update `orders` to `cancelled` with `cancelled_at`, clear the payment
 *      lock and set `updated_at`. The update repeats `order_status = 'pending'`
 *      and `payment_status <> 'paid'`; when it affects no row, roll back,
 *      re-read the order and answer `ORDER_NOT_PENDING` (studio has it) or
 *      `ORDER_NOT_CANCELLABLE`
 *   8. In the same transaction, mark active `payments` rows
 *      (`created`/`authorized`) `failed` with reason "Order cancelled by
 *      shopper" (`voidActivePayments`), close open `order_cancel_requests`
 *      rows as `approved`, and release the order's reserved coupon redemption
 *      with reason "Order cancelled by shopper" (`releaseRedemption`)
 *   9. Commit, release the connection, and write the `ORDER_CANCELLED` audit
 *      row in a try/catch
 *   10. For a started order, allow only a request: a direct-cancel attempt is
 *       refused with `ORDER_NOT_PENDING` and the status message
 *   11. Reject with `REQUEST_ALREADY_OPEN`, `REQUEST_ALREADY_REJECTED` or
 *       `ORDER_NOT_REQUESTABLE` when the order already has such a request
 *   12. Insert one `order_cancel_requests` row as `pending`, write the
 *       `ORDER_CANCEL_REQUESTED` audit row and return 201
 *   13. Roll back on error, release the connection in `finally`, and answer 500
 *       when a database write fails
 */
export async function POST(
  req: NextRequest,
  context: { params: Promise<{ orderId: string }> },
) {
  const guard = await requireAuth({
    label: "POST /api/user/orders/[orderId]/cancel",
  });
  if (!guard.ok) return guard.response;

  const userId = guard.session.user.id;
  if (!userId) {
    return apiError(401, "UNAUTHORIZED", "Sign in to cancel an order");
  }

  const { orderId: rawOrderId } = await context.params;
  const orderId = rawOrderId.trim();

  if (orderId.length < 10 || orderId.length > 40) {
    return apiError(400, "INVALID_INPUT", "A valid order id is required");
  }

  const body = await req.json().catch(() => null);
  const rawAction = (body as { action?: unknown } | null)?.action;
  const rawReason = (body as { reason?: unknown } | null)?.reason;

  if (
    rawAction !== undefined &&
    rawAction !== null &&
    !isCancelAction(rawAction)
  ) {
    return apiError(
      400,
      "INVALID_INPUT",
      'The action must be "cancel" or "request"',
    );
  }

  const action: CancelAction | null =
    rawAction === "cancel" || rawAction === "request" ? rawAction : null;

  if (rawReason !== undefined && rawReason !== null) {
    if (typeof rawReason !== "string") {
      return apiError(400, "INVALID_INPUT", "The reason must be text");
    }
    if (rawReason.trim().length > REASON_MAX) {
      return apiError(
        400,
        "INVALID_INPUT",
        `Keep the reason under ${REASON_MAX} characters`,
      );
    }
  }

  const reason =
    typeof rawReason === "string" && rawReason.trim() !== ""
      ? rawReason.trim()
      : null;

  try {
    const pool = await getPool();

    const [orderRows] = await pool.query<OwnOrderRow[]>(
      `SELECT id, order_number, order_status, payment_status
         FROM orders
        WHERE id = ? AND user_id = ?
        LIMIT 1`,
      [orderId, userId],
    );
    const order = orderRows[0];

    if (!order) {
      return apiError(404, "NOT_FOUND", "Order not found");
    }

    if (
      !(ACTIVE_ORDER_STATUSES as readonly OrderStatus[]).includes(
        order.order_status,
      )
    ) {
      return orderConflict(
        "ORDER_NOT_REQUESTABLE",
        "This order can no longer be cancelled",
        order,
      );
    }

    /* Live read: only a pending order is cancelled directly. Once the studio
       accepted it, the shopper has to request a cancellation instead. */
    if (order.order_status === "pending") {
      if (order.payment_status === "paid") {
        return orderConflict(
          "ORDER_NOT_REQUESTABLE",
          "This order can no longer be cancelled",
          order,
        );
      }

      const conn = await pool.getConnection();
      let cancelledAt = getCurrentDateTime();
      let voidedPayments = 0;

      try {
        await conn.beginTransaction();
        cancelledAt = getCurrentDateTime();

        /* Lock the order row first and decide against the locked row, so a
           pay or status change cannot slip in between the check and the
           update (same lock order as pay and cancel-payment). */
        const [lockedRows] = await conn.query<OwnOrderRow[]>(
          `SELECT id, order_number, order_status, payment_status,
                  DATE_FORMAT(payment_lock_until, '%Y-%m-%d %H:%i:%s') AS payment_lock_until
             FROM orders
            WHERE id = ? AND user_id = ?
            LIMIT 1
            FOR UPDATE`,
          [order.id, userId],
        );
        const locked = lockedRows[0];

        if (!locked) {
          await conn.rollback();
          return apiError(404, "NOT_FOUND", "Order not found");
        }

        if (
          !(ACTIVE_ORDER_STATUSES as readonly OrderStatus[]).includes(
            locked.order_status,
          )
        ) {
          await conn.rollback();
          return orderConflict(
            "ORDER_NOT_REQUESTABLE",
            "This order can no longer be cancelled",
            locked,
          );
        }

        if (locked.order_status !== "pending") {
          await conn.rollback();
          return orderConflict(
            "ORDER_NOT_PENDING",
            directCancelRefusedMessage(locked.order_status),
            locked,
          );
        }

        if (locked.payment_status === "paid") {
          await conn.rollback();
          return orderConflict(
            "ORDER_NOT_REQUESTABLE",
            "This order can no longer be cancelled",
            locked,
          );
        }

        /* A live checkout blocks direct cancel until its lock expires, so the
           order is never closed under a payment that may still complete. */
        const retryAfterMinutes = paymentLockRetryMinutes(
          locked.payment_lock_until ?? null,
          cancelledAt,
        );
        if (retryAfterMinutes !== null) {
          await conn.rollback();
          return noStore(
            {
              error: `A payment is in progress for this order. Please try to cancel after ${retryAfterMinutes} minute(s).`,
              code: "PAYMENT_IN_PROGRESS",
              retryAfterMinutes,
              orderStatus: locked.order_status,
              paymentStatus: locked.payment_status,
            },
            { status: 409 },
          );
        }

        const [result] = await conn.query(
          `UPDATE orders
              SET order_status = 'cancelled',
                  cancelled_at = COALESCE(cancelled_at, ?),
                  payment_lock_until = NULL,
                  updated_at = ?
            WHERE id = ? AND user_id = ?
              AND order_status = 'pending'
              AND payment_status <> 'paid'`,
          [cancelledAt, cancelledAt, order.id, userId],
        );

        const affected =
          typeof result === "object" &&
          result !== null &&
          "affectedRows" in result
            ? Number((result as { affectedRows?: number }).affectedRows ?? 0)
            : 0;

        if (affected === 0) {
          await conn.rollback();

          /* The order moved while this cancel was in flight. Read it again so
             the shopper is told the real status instead of a generic failure. */
          const [freshRows] = await pool.query<OwnOrderRow[]>(
            `SELECT id, order_number, order_status, payment_status
               FROM orders
              WHERE id = ? AND user_id = ?
              LIMIT 1`,
            [order.id, userId],
          );
          const fresh = freshRows[0];

          if (!fresh) {
            return apiError(404, "NOT_FOUND", "Order not found");
          }

          if (
            !(ACTIVE_ORDER_STATUSES as readonly OrderStatus[]).includes(
              fresh.order_status,
            )
          ) {
            return orderConflict(
              "ORDER_NOT_REQUESTABLE",
              "This order can no longer be cancelled",
              fresh,
            );
          }

          if (fresh.order_status !== "pending") {
            return orderConflict(
              "ORDER_NOT_PENDING",
              directCancelRefusedMessage(fresh.order_status),
              fresh,
            );
          }

          return orderConflict(
            "ORDER_NOT_CANCELLABLE",
            "This order can no longer be cancelled",
            fresh,
          );
        }

        voidedPayments = await voidActivePayments(
          conn,
          order.id,
          "Order cancelled by shopper",
          cancelledAt,
        );

        /* Close any open cancellation request too, so a closed order never shows
           a stale "waiting for the studio" note. */
        await conn.query(
          `UPDATE order_cancel_requests
              SET status = 'approved', decided_by = ?, decided_at = ?, updated_at = ?
            WHERE order_id = ? AND status = 'pending'`,
          [userId, cancelledAt, cancelledAt, order.id],
        );

        await releaseRedemption(conn, {
          orderId: order.id,
          reason: "Order cancelled by shopper",
          now: cancelledAt,
        });

        await conn.commit();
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

      try {
        await auditLog.log(pool, {
          userId,
          action: "ORDER_CANCELLED",
          entityType: "ORDER",
          entityId: order.id,
          description: `Cancelled order ${order.order_number} by the shopper`,
          metadata: {
            from: order.order_status,
            to: "cancelled",
            orderNumber: order.order_number,
            paymentStatus: order.payment_status,
            voidedPayments,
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
          orderStatus: "cancelled" as OrderStatus,
        },
      });
    }

    /* The studio has the order in hand. Only a cancellation request is allowed;
       a stale page trying to cancel directly gets the status error back. */
    const wantsRequest =
      action === "request" ||
      (action === null && order.payment_status === "paid");

    if (!wantsRequest) {
      return orderConflict(
        "ORDER_NOT_PENDING",
        directCancelRefusedMessage(order.order_status),
        order,
      );
    }

    if (needsApproval(order.order_status)) {
      const [requestRows] = await pool.query<OpenRequestRow[]>(
        `SELECT id, status
           FROM order_cancel_requests
          WHERE order_id = ?
          ORDER BY created_at DESC, id DESC
          LIMIT 1`,
        [order.id],
      );
      const previous = requestRows[0];

      if (previous?.status === "pending") {
        return apiError(
          409,
          "REQUEST_ALREADY_OPEN",
          "Your cancellation request is already with the studio",
        );
      }

      if (previous?.status === "rejected") {
        return apiError(
          409,
          "REQUEST_ALREADY_REJECTED",
          "The studio already declined a cancellation for this order",
        );
      }

      if (previous?.status === "approved") {
        return apiError(
          409,
          "ORDER_NOT_REQUESTABLE",
          "This order can no longer be cancelled",
        );
      }

      const requestId = generateULID("ocr");
      const now = getCurrentDateTime();

      await pool.query(
        `INSERT INTO order_cancel_requests
                (id, order_id, user_id, reason, status, created_at)
         VALUES (?, ?, ?, ?, 'pending', ?)`,
        [requestId, order.id, userId, reason, now],
      );

      try {
        await auditLog.log(pool, {
          userId,
          action: "ORDER_CANCEL_REQUESTED",
          entityType: "ORDER",
          entityId: order.id,
          description: `Cancellation requested for order ${order.order_number}`,
          metadata: {
            requestId,
            orderNumber: order.order_number,
            orderStatus: order.order_status,
            hasReason: reason !== null,
          },
        });
      } catch {
        /* audit must never break the response */
      }

      return noStore(
        {
          ok: true,
          cancelRequest: {
            id: requestId,
            status: "pending" as OrderCancelRequestStatus,
            reason,
            requestedAt: now,
            decidedAt: null,
          },
        },
        { status: 201 },
      );
    }

    return orderConflict(
      "ORDER_NOT_REQUESTABLE",
      "This order can no longer be cancelled",
      order,
    );
  } catch (err) {
    console.error("[USER ORDER CANCEL - POST]", err);
    return apiError(500, "SERVER_ERROR", "Could not cancel your order");
  }
}
