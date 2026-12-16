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

interface OwnOrderRow extends RowDataPacket {
  id: string;
  order_number: string;
  order_status: OrderStatus;
  payment_status: PaymentStatus;
}

interface OpenRequestRow extends RowDataPacket {
  id: string;
  status: OrderCancelRequestStatus;
}

const REASON_MAX = 500;

/** True for a status where the studio has the order in hand. */
function needsApproval(status: OrderStatus): boolean {
  return (CANCEL_REQUEST_ORDER_STATUSES as readonly OrderStatus[]).includes(
    status,
  );
}

/**
 * Cancels an order, or asks the studio to cancel it.
 *
 * @async
 * @function POST
 * @description One entry point for the shopper. The gate is payment status:
 *              an unpaid active order (`pending`, `accepted`,
 *              `crafting_in_progress`, `slight_delay`, `almost_done`, `shipped`)
 *              is cancelled on the spot: its status becomes `cancelled` with
 *              `cancelled_at` and `updated_at`, its payment lock is cleared,
 *              active `created`/`authorized` payment rows become `failed`, any
 *              open cancellation request is closed as `approved`, and an
 *              `ORDER_CANCELLED` audit entry is written. A paid order cannot be
 *              cancelled alone, so this stores one `order_cancel_requests` row
 *              as `pending` and leaves the order untouched; a manager approves
 *              or rejects it from the staff orders page. A shopper may hold one
 *              open request per order, and a rejected request ends the matter:
 *              they cannot ask again.
 *
 * @param {NextRequest} req - The request with an optional JSON body
 * @param {Object} context - Next.js route context
 * @param {Promise<{ orderId: string }>} context.params - Route parameters
 *
 * @body {string} [reason] - Why the shopper wants to cancel; at most 500
 *       characters. Only used for a started order.
 *
 * @returns {Promise<NextResponse>} For an unpaid order:
 *          `{ ok: true, order: { id, orderNumber, orderStatus } }`.
 *          For a paid order:
 *          `{ ok: true, cancelRequest: { id, status, reason, requestedAt,
 *          decidedAt } }` with status 201. Both carry `Cache-Control: no-store`.
 *
 * @throws {400} `INVALID_INPUT` - Bad order id, or a reason over 500 characters
 * @throws {401} Unauthorized - No session, inactive account, or no session id
 * @throws {404} `NOT_FOUND` - No order with this id for this shopper
 * @throws {409} `ORDER_NOT_CANCELLABLE` - The order changed before the direct
 *               cancel update landed
 * @throws {409} `ORDER_NOT_REQUESTABLE` - The order is delivered, cancelled, or
 *               paid and outside the requestable statuses
 * @throws {409} `REQUEST_ALREADY_OPEN` - A request is already waiting for an
 *               answer
 * @throws {409} `REQUEST_ALREADY_REJECTED` - The studio already said no
 * @throws {500} `SERVER_ERROR` - Database failure while reading or writing
 *
 * @description Workflow:
 *   1. Run `requireAuth()` and read the trusted user id
 *   2. Validate the order id and the optional reason
 *   3. Read the order for this user; 404 when missing
 *   4. A delivered or cancelled order is refused
 *   5. An unpaid order is cancelled on the spot: status `cancelled`, lock
 *      cleared, active payment rows `failed`, open requests `approved`
 *   6. A paid order in a requestable status stores one
 *      `order_cancel_requests` row as `pending`, refusing an open or a rejected
 *      one
 *   7. Anything else is refused
 *   8. Write the matching audit entry
 *   9. Return the new status or request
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
  const rawReason = (body as { reason?: unknown } | null)?.reason;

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
      return apiError(
        409,
        "ORDER_NOT_REQUESTABLE",
        "This order can no longer be cancelled",
      );
    }

    /* Before payment, the shopper cancels the order directly. */
    if (order.payment_status !== "paid") {
      const conn = await pool.getConnection();
      let cancelledAt = getCurrentDateTime();

      try {
        await conn.beginTransaction();
        cancelledAt = getCurrentDateTime();

        const [result] = await conn.query(
          `UPDATE orders
              SET order_status = 'cancelled',
                  cancelled_at = COALESCE(cancelled_at, ?),
                  payment_lock_until = NULL,
                  updated_at = ?
            WHERE id = ? AND user_id = ?
              AND order_status NOT IN ('delivered', 'cancelled')`,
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
          return apiError(
            409,
            "ORDER_NOT_CANCELLABLE",
            "This order can no longer be cancelled",
          );
        }

        await conn.query(
          `UPDATE payments
              SET status = 'failed',
                  failure_reason = 'Order cancelled by shopper',
                  updated_at = ?
            WHERE order_id = ?
              AND gateway = 'razorpay'
              AND status IN ('created', 'authorized')`,
          [cancelledAt, order.id],
        );

        /* Close any open cancellation request too, so a closed order never shows
           a stale "waiting for the studio" note. */
        await conn.query(
          `UPDATE order_cancel_requests
              SET status = 'approved', decided_by = ?, decided_at = ?, updated_at = ?
            WHERE order_id = ? AND status = 'pending'`,
          [userId, cancelledAt, cancelledAt, order.id],
        );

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

    /* A paid order needs the studio's approval. */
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

    return apiError(
      409,
      "ORDER_NOT_REQUESTABLE",
      "This order can no longer be cancelled",
    );
  } catch (err) {
    console.error("[USER ORDER CANCEL - POST]", err);
    return apiError(500, "SERVER_ERROR", "Could not cancel your order");
  }
}
