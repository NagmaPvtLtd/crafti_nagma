import { NextRequest } from "next/server";
import type { RowDataPacket } from "mysql2/promise";

import { getPool } from "../../../../../lib/Database/main.db";
import { auditLog } from "../../../../../services/AuditLog.service";
import type { PaymentStatus } from "../../../../../types/Order/Order.types";
import {
  apiError,
  invalidInput,
  noStore,
} from "../../../../../utils/Api/apiResponse.util";
import { requireManager } from "../../../../../utils/Auth/Auth.requireRole.util";
import { getCurrentDateTime } from "../../../../../utils/ValueFetcher/getDateTime.util";
import { markRedemptionRefunded } from "../../../../../utils/Discount/discountRedemption.util";

interface RefundOrderRow extends RowDataPacket {
  id: string;
  order_number: string;
  payment_status: PaymentStatus;
  order_refunded: boolean | number;
}

/**
 * Marks a cancelled or rejected paid order's manual UPI refund as complete.
 *
 * @async
 * @function PATCH
 * @description Behind the manager guard. Sets `orders.payment_status` to
 *              `refunded` and marks the captured payment row `refunded`.
 *              Idempotent when the order is already refunded. In the same
 *              transaction it moves the order's coupon redemption from
 *              `redeemed` to `refunded` (`markRedemptionRefunded`, reason
 *              "Manual refund completed"). Writes a `PAYMENT_REFUNDED` audit
 *              row after commit; an audit failure is swallowed.
 *
 * @param {NextRequest} _req - Unused request (no body is read)
 * @param {Object} context - Next.js route context
 * @param {Promise<{ orderId: string }>} context.params - Route parameters
 *
 * @returns {Promise<NextResponse>} `{ ok: true, order: { id, orderNumber,
 *          paymentStatus } }` with `Cache-Control: no-store`
 *
 * @throws {400} Validation failed - Bad order id
 * @throws {401} Unauthorized - No session
 * @throws {403} Forbidden - Role below manager
 * @throws {404} `NOT_FOUND` - No such order
 * @throws {409} `NOT_REFUND_PENDING` - The order is not marked for a refund
 * @throws {500} `SERVER_ERROR` - Database failure while writing
 *
 * @description Workflow:
 *   1. Run `requireManager()`
 *   2. Validate the order id (10–40 chars)
 *   3. Initialize the database pool, take a connection and begin a transaction
 *   4. Lock and read the order (`FOR UPDATE`); answer 404 when missing
 *   5. Answer 409 `NOT_REFUND_PENDING` when `order_refunded` is false
 *   6. Commit and return the current `refunded` status when it is already refunded
 *   7. Set `orders.payment_status = 'refunded'` and update `updated_at`
 *   8. Mark matching captured `payments` rows `refunded` with `updated_at`
 *   9. Move the order's coupon redemption to `refunded` with reason "Manual
 *      refund completed" (`markRedemptionRefunded`)
 *   10. Commit and write the `PAYMENT_REFUNDED` audit row in a try/catch
 *   11. Return 200 `no-store` with the order id, order number and payment status;
 *       roll back on error and release the connection in `finally`
 */
export async function PATCH(
  _req: NextRequest,
  context: { params: Promise<{ orderId: string }> },
) {
  const guard = await requireManager({
    label: "PATCH /api/manager/cancellation-refunds/[orderId]",
    forbiddenMessage: "Only staff can complete refunds",
  });
  if (!guard.ok) return guard.response;

  const { orderId: rawOrderId } = await context.params;
  const orderId = rawOrderId.trim();

  if (orderId.length < 10 || orderId.length > 40) {
    return invalidInput({ orderId: ["A valid order id is required"] });
  }

  try {
    const pool = await getPool();
    const conn = await pool.getConnection();

    try {
      await conn.beginTransaction();

      const [rows] = await conn.query<RefundOrderRow[]>(
        `SELECT id, order_number, payment_status, order_refunded
           FROM orders
          WHERE id = ?
          LIMIT 1
          FOR UPDATE`,
        [orderId],
      );
      const order = rows[0];

      if (!order) {
        await conn.rollback();
        return apiError(404, "NOT_FOUND", "Order not found");
      }

      if (!order.order_refunded) {
        await conn.rollback();
        return apiError(
          409,
          "NOT_REFUND_PENDING",
          "This order is not marked for a refund",
        );
      }

      if (order.payment_status === "refunded") {
        await conn.commit();
        return noStore({
          ok: true,
          order: {
            id: order.id,
            orderNumber: order.order_number,
            paymentStatus: "refunded" as PaymentStatus,
          },
        });
      }

      const now = getCurrentDateTime();

      await conn.query(
        `UPDATE orders
            SET payment_status = 'refunded', updated_at = ?
          WHERE id = ?`,
        [now, order.id],
      );

      await conn.query(
        `UPDATE payments
            SET status = 'refunded', updated_at = ?
          WHERE order_id = ? AND status = 'captured'`,
        [now, order.id],
      );

      await markRedemptionRefunded(conn, {
        orderId: order.id,
        reason: "Manual refund completed",
        now,
      });

      await conn.commit();

      try {
        await auditLog.log(pool, {
          userId: guard.session.user.id ?? null,
          action: "PAYMENT_REFUNDED",
          entityType: "ORDER",
          entityId: order.id,
          description: `Manual refund completed for order ${order.order_number}`,
          metadata: {
            orderId: order.id,
            orderNumber: order.order_number,
            source: "manual_upi",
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
          paymentStatus: "refunded" as PaymentStatus,
        },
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
    console.error("[MANAGER CANCELLATION REFUNDS - PATCH]", err);
    return apiError(500, "SERVER_ERROR", "Could not complete the refund");
  }
}
