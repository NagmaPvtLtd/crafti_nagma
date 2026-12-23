import { NextRequest } from "next/server";
import type { RowDataPacket } from "mysql2/promise";
import { z } from "zod";

import { getPool } from "../../../../../../lib/Database/main.db";
import {
  apiError,
  invalidInput,
  noStore,
} from "../../../../../../utils/Api/apiResponse.util";
import { requireAuth } from "../../../../../../utils/Auth/Auth.requireRole.util";
import { getCurrentDateTime } from "../../../../../../utils/ValueFetcher/getDateTime.util";

/**
 * Validates the optional Razorpay order id sent by a closed checkout
 *
 * @description Trims the field and allows 1–255 characters when present; an
 *              empty body is accepted so the endpoint can clear every active
 *              attempt for the order.
 */
const cancelPaymentBodySchema = z.object({
  razorpayOrderId: z.string().trim().min(1).max(255).optional(),
});

interface OwnOrderRow extends RowDataPacket {
  id: string;
  payment_lock_until: string | null;
}

interface ActiveCountRow extends RowDataPacket {
  active: number | string;
}

/**
 * Cancels an unfinished checkout payment and clears the order payment lock.
 *
 * @async
 * @function POST
 * @description Called when Razorpay closes Checkout after its timeout or the
 *              shopper closes it. Locks the user's order row with `FOR UPDATE`,
 *              marks matching `created`/`authorized` `payments` rows as
 *              `failed` with reason "Checkout cancelled by shopper", and — only
 *              when `orders.payment_lock_until` has expired — marks the
 *              remaining `created`/`authorized` rows as `failed` with reason
 *              "Payment session timed out" (a live lock leaves other active
 *              attempts alone). Clears `orders.payment_lock_until` and moves
 *              `orders.payment_status` from `pending` to `failed` when no
 *              active payment remains for the order. A captured payment is
 *              never changed. The call is idempotent: a second cancel returns
 *              `cleared: 0`.
 *
 * @param {NextRequest} req - The incoming HTTP request with an optional JSON body
 * @param {Object} context - Next.js route context
 * @param {Promise<{ orderId: string }>} context.params - Route parameters
 *              (`(await context.params).orderId`, trimmed to 10–40 characters)
 *
 * @body {string} [razorpayOrderId] - Razorpay order id of the closed checkout (trimmed, 1–255 chars); omitted clears every active attempt for the order
 *
 * @returns {Promise<NextResponse>} JSON response with:
 *   - ok: always `true`
 *   - cleared: number of `payments` rows changed from `created`/`authorized` to `failed`
 *
 * @throws {400} `INVALID_INPUT` - `orderId` is shorter than 10 or longer than 40 characters
 * @throws {400} Validation failed - body is not an object or `razorpayOrderId` is invalid (body carries `details.fieldErrors`)
 * @throws {401} Unauthorized - no active session or no session user id
 * @throws {404} `NOT_FOUND` - no order with this id belongs to this shopper
 * @throws {500} `SERVER_ERROR` - database failure while locking, updating or counting rows
 *
 * @description Workflow:
 *   1. Require an active session with `requireAuth()` and read the trusted `userId`
 *   2. Trim `orderId` and reject when its length is outside 10–40 characters
 *   3. Parse the optional JSON body with `cancelPaymentBodySchema`; invalid input returns 400 Validation failed with flattened field errors
 *   4. Initialize the database pool with `getPool()` and take a connection
 *   5. Begin a transaction and select the user's order row with `FOR UPDATE` (including `payment_lock_until` as a MySQL formatted string); answer 404 `NOT_FOUND` when missing
 *   6. Update matching `payments` rows (`order_id`, `gateway = 'razorpay'`, `status IN ('created', 'authorized')`, plus `gateway_order_id` when sent) to `failed`, reason "Checkout cancelled by shopper", with `updated_at`
 *   7. When `orders.payment_lock_until` is `NULL` or in the past, mark the remaining `created`/`authorized` rows as `failed`, reason "Payment session timed out" (a live lock leaves other active rows untouched)
 *   8. Count remaining `created`/`authorized` payment rows for the order
 *   9. Clear `orders.payment_lock_until` to `NULL`, change `orders.payment_status` from `pending` to `failed`, and update `updated_at` when no active payment remains
 *   10. Commit the transaction
 *   11. Return 200 `no-store` JSON with `ok` and the number of cleared payment rows
 *   12. Roll back on error, release the connection in `finally`, and answer 500 `SERVER_ERROR`
 */
export async function POST(
  req: NextRequest,
  context: { params: Promise<{ orderId: string }> },
) {
  const guard = await requireAuth({
    label: "POST /api/user/orders/[orderId]/cancel-payment",
  });
  if (!guard.ok) return guard.response;

  const userId = guard.session.user.id;
  if (!userId) {
    return apiError(401, "UNAUTHORIZED", "Sign in to cancel the payment");
  }

  const { orderId: rawOrderId } = await context.params;
  const orderId = rawOrderId.trim();

  if (orderId.length < 10 || orderId.length > 40) {
    return apiError(400, "INVALID_INPUT", "A valid order id is required");
  }

  const body = await req.json().catch(() => null);
  const parsed = cancelPaymentBodySchema.safeParse(body ?? {});
  if (!parsed.success) {
    return invalidInput(parsed.error.flatten().fieldErrors);
  }

  const razorpayOrderId = parsed.data.razorpayOrderId ?? null;
  const pool = await getPool();
  const conn = await pool.getConnection();

  try {
    await conn.beginTransaction();

    const [orderRows] = await conn.query<OwnOrderRow[]>(
      `SELECT id, DATE_FORMAT(payment_lock_until, '%Y-%m-%d %H:%i:%s') AS payment_lock_until
         FROM orders
        WHERE id = ? AND user_id = ?
        LIMIT 1
        FOR UPDATE`,
      [orderId, userId],
    );
    const order = orderRows[0];

    if (!order) {
      await conn.rollback();
      return apiError(404, "NOT_FOUND", "Order not found");
    }

    const now = getCurrentDateTime();
    const updateParams: string[] = [now, orderId];
    let updateSql = `UPDATE payments
          SET status = 'failed',
              failure_reason = 'Checkout cancelled by shopper',
              updated_at = ?
        WHERE order_id = ?
          AND gateway = 'razorpay'
          AND status IN ('created', 'authorized')`;

    if (razorpayOrderId) {
      updateSql += " AND gateway_order_id = ?";
      updateParams.push(razorpayOrderId);
    }

    const [result] = await conn.query(updateSql, updateParams);
    const cleared =
      typeof result === "object" &&
      result !== null &&
      "affectedRows" in result
        ? Number((result as { affectedRows?: number }).affectedRows ?? 0)
        : 0;

    /* Other active rows only count as stale once the order payment lock has
       expired (Checkout timeout + buffer). While the lock is live, a closing
       attempt only releases itself and leaves any other active attempt alone. */
    const lockExpired =
      order.payment_lock_until === null || order.payment_lock_until <= now;

    if (lockExpired) {
      await conn.query(
        `UPDATE payments
            SET status = 'failed',
                failure_reason = 'Payment session timed out',
                updated_at = ?
          WHERE order_id = ?
            AND gateway = 'razorpay'
            AND status IN ('created', 'authorized')`,
        [now, orderId],
      );
    }

    const [activeRows] = await conn.query<ActiveCountRow[]>(
      `SELECT COUNT(*) AS active
         FROM payments
        WHERE order_id = ?
          AND gateway = 'razorpay'
          AND status IN ('created', 'authorized')`,
      [orderId],
    );

    if (Number(activeRows[0]?.active ?? 0) === 0) {
      await conn.query(
        `UPDATE orders
            SET payment_lock_until = NULL,
                payment_status = CASE
                  WHEN payment_status = 'pending' THEN 'failed'
                  ELSE payment_status
                END,
                updated_at = ?
          WHERE id = ?`,
        [now, orderId],
      );
    }

    await conn.commit();

    return noStore({ ok: true, cleared });
  } catch (err) {
    try {
      await conn.rollback();
    } catch {
      /* the transaction may already be closed */
    }
    console.error("[USER ORDER CANCEL PAYMENT - POST]", err);
    return apiError(500, "SERVER_ERROR", "Could not cancel the payment");
  } finally {
    conn.release();
  }
}
