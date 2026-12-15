import { NextRequest } from "next/server";
import type { RowDataPacket } from "mysql2/promise";

import { getPool } from "../../../../../../lib/Database/main.db";
import { setting } from "../../../../../../services/Setting.service";
import type { InitiatePaymentResponse } from "../../../../../../types/Order/Order.types";
import {
  apiError,
  noStore,
} from "../../../../../../utils/Api/apiResponse.util";
import { requireAuth } from "../../../../../../utils/Auth/Auth.requireRole.util";
import { toNumber } from "../../../../../../utils/Formator/toNumber.util";
import { generateULID } from "../../../../../../utils/generateULID.util";
import {
  formatSqlDateTime,
  getCurrentDateTime,
} from "../../../../../../utils/ValueFetcher/getDateTime.util";
import {
  getRazorpayKeyId,
  RazorpayApiError,
  razorpayRequest,
  type RazorpayOrder,
} from "../../../../../../utils/Payment/razorpay.util";

/**
 * Payment lock duration for the pay-now flow
 *
 * @description `orders.payment_lock_until` (plus any `payments` row in
 *              `created`/`authorized` state younger than `PAYMENT_LOCK_MS`)
 *              blocks every other pay attempt for the order.
 *              `PAYMENT_LOCK_MINUTES` is the same window in minutes.
 */
const PAYMENT_LOCK_MINUTES = 5;
const PAYMENT_LOCK_MS = PAYMENT_LOCK_MINUTES * 60 * 1000;

interface OwnOrderRow extends RowDataPacket {
  id: string;
  order_number: string;
  order_status: string;
  payment_status: string;
  payment_lock_until: string | null;
  total: number | string;
  razorpay_fee: number | string;
  shipping_first_name: string;
  shipping_last_name: string | null;
  shipping_email: string | null;
  shipping_phone: string | null;
}

interface ActivePaymentRow extends RowDataPacket {
  id: string;
  created_at: string;
}

/**
 * Starts a Razorpay payment for an accepted, unpaid order with a 5-minute lock.
 *
 * @async
 * @function POST
 * @description Locks the order row, refuses while another payment for the
 *              same order is still inside its 5-minute lock window, creates a
 *              Razorpay order for the payable amount (`total + razorpay_fee`,
 *              where `razorpay_fee` was stored at order placement as 2% of the
 *              goods subtotal plus 18% GST), and stores one `payments` row as
 *              `created`. It sets
 *              `orders.payment_lock_until` to 5 minutes ahead, so another
 *              device gets `409 PAYMENT_IN_PROGRESS` while the lock is active.
 *              Closing the tab leaves the lock in place, so it expires on its
 *              own after 5 minutes. A stale `created`/`authorized` row is
 *              marked `failed` before a new attempt starts.
 *
 * @param {NextRequest} _req - Unused HTTP request (no request body is read)
 * @param {Object} context - Next.js route context
 * @param {Promise<{ orderId: string }>} context.params - Route parameters
 *              (`(await context.params).orderId`, trimmed to 10–40 characters)
 *
 * @returns {Promise<NextResponse>} JSON response with:
 *   - ok: always `true`
 *   - paymentId: new `payments.id` (`generateULID("pay")`)
 *   - razorpayOrderId: Razorpay order id returned by the Orders API
 *   - amount: payable amount in paise (`total + razorpay_fee`)
 *   - currency: always `INR`
 *   - keyId: `RAZORPAY_KEY_ID` for checkout
 *   - orderNumber: `orders.order_number`
 *   - customer: `{ name, email, contact }` from the order shipping snapshot
 *
 * @throws {400} `INVALID_INPUT` - `orderId` is shorter than 10 or longer than 40 characters
 * @throws {400} `INVALID_AMOUNT` - payable amount in paise is below 100 or not finite
 * @throws {401} Unauthorized - no active session or no session user id
 * @throws {404} `NOT_FOUND` - no order with this id belongs to this shopper
 * @throws {409} `ORDER_ALREADY_PAID` - `orders.payment_status` is already `paid`
 * @throws {409} `ORDER_NOT_PAYABLE` - `orders.order_status` is not `accepted`
 * @throws {409} `PAYMENT_IN_PROGRESS` - another `payments` row for the order is `created` or `authorized` inside the 5-minute lock window (body carries `retryAfterMinutes`)
 * @throws {500} `SERVER_ERROR` - database failure while locking, updating or inserting payment rows
 * @throws {502} `RAZORPAY_ERROR` - Razorpay order creation failed or returned a different id, amount or currency
 *
 * @description Workflow:
 *   1. Require an active session with `requireAuth()` and read the trusted `userId`
 *   2. Trim `orderId` and reject when its length is outside 10–40 characters
 *   3. Initialize the database pool with `getPool()` and take a connection
 *   4. Begin a transaction and select the user's order row with `FOR UPDATE` (including `payment_lock_until` as a MySQL formatted string); answer 404 when missing
 *   5. Answer 409 `ORDER_ALREADY_PAID` when `orders.payment_status = 'paid'`
 *   6. Answer 409 `ORDER_NOT_PAYABLE` when `orders.order_status <> 'accepted'`
 *   7. Read the newest `created`/`authorized` `payments` row for the order with `FOR UPDATE` (formatted `created_at`) and compute the 5-minute lock cutoff
 *   8. When `orders.payment_lock_until` is in the future or that payment row is younger than 5 minutes, roll back and answer 409 `PAYMENT_IN_PROGRESS` with `retryAfterMinutes` (minimum 1)
 *   9. Mark older `created`/`authorized` payment rows for the order as `failed` with reason "Payment session timed out"
 *   10. Compute payable as `total + razorpay_fee`, convert to paise, and refuse with 400 `INVALID_AMOUNT` below 100 paise
 *   11. Create a Razorpay order with `POST /orders` (amount in paise, currency `INR`, receipt = `order_number`, notes `orderId`/`orderNumber`/`userId`); refuse with 502 when id, amount or currency does not match
 *   12. Set `orders.payment_lock_until` to 5 minutes ahead, reset `orders.payment_status` from `failed` to `pending`, and update `updated_at`
 *   13. Generate `payments.id` with `generateULID("pay")` and insert one `payments` row as `created` (`gateway = 'razorpay'`, Razorpay order id, payable amount, `INR`, current UTC time)
 *   14. Commit the transaction
 *   15. Return 200 `no-store` JSON with payment id, Razorpay order id, amount in paise, currency, public key id, order number and customer prefill
 *   16. Roll back on error, release the connection in `finally`, and answer 502 `RAZORPAY_ERROR` for Razorpay errors or 500 `SERVER_ERROR` for other failures
 */
export async function POST(
  _req: NextRequest,
  context: { params: Promise<{ orderId: string }> },
) {
  const guard = await requireAuth({
    label: "POST /api/user/orders/[orderId]/pay",
  });
  if (!guard.ok) return guard.response;

  const userId = guard.session.user.id;
  if (!userId) {
    return apiError(401, "UNAUTHORIZED", "Sign in to pay for an order");
  }

  const { orderId: rawOrderId } = await context.params;
  const orderId = rawOrderId.trim();

  if (orderId.length < 10 || orderId.length > 40) {
    return apiError(400, "INVALID_INPUT", "A valid order id is required");
  }

  const pool = await getPool();

  /* Payment-gate check: the `backend:payment` toggle must be ON. When it is
     off the payment gateway is disabled and no payment can be created. */
  const paymentGate = await setting.isBackendPayment(pool);
  console.log(
    `[USER ORDER PAY - POST] ➤ toggle "${paymentGate.name}" = ${paymentGate.value}`,
  );
  if (!paymentGate.value) {
    return apiError(
      403,
      "PAYMENT_GATEWAY_DISABLED",
      "Payment gateway is disabled",
    );
  }

  const conn = await pool.getConnection();

  try {
    await conn.beginTransaction();

    const [orderRows] = await conn.query<OwnOrderRow[]>(
      `SELECT id, order_number, order_status, payment_status,
              DATE_FORMAT(payment_lock_until, '%Y-%m-%d %H:%i:%s') AS payment_lock_until,
              total, razorpay_fee,
              shipping_first_name, shipping_last_name,
              shipping_email, shipping_phone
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

    if (order.payment_status === "paid") {
      await conn.rollback();
      return apiError(409, "ORDER_ALREADY_PAID", "This order is already paid");
    }

    if (order.order_status !== "accepted") {
      await conn.rollback();
      return apiError(
        409,
        "ORDER_NOT_PAYABLE",
        "This order is not ready for payment",
      );
    }

    const now = getCurrentDateTime();
    const lockCutoff = formatSqlDateTime(
      new Date(Date.now() - PAYMENT_LOCK_MS),
    );

    const [activeRows] = await conn.query<ActivePaymentRow[]>(
      `SELECT id, DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') AS created_at
         FROM payments
        WHERE order_id = ?
          AND gateway = 'razorpay'
          AND status IN ('created', 'authorized')
        ORDER BY created_at DESC, id DESC
        LIMIT 1
        FOR UPDATE`,
      [orderId],
    );
    const active = activeRows[0];

    const orderLocked =
      order.payment_lock_until !== null && order.payment_lock_until > now;
    const paymentLocked =
      active !== undefined && active.created_at > lockCutoff;

    if (orderLocked || paymentLocked) {
      const lockEndsAt = orderLocked
        ? order.payment_lock_until!
        : formatSqlDateTime(
            new Date(
              Date.parse(`${active.created_at.replace(" ", "T")}Z`) +
                PAYMENT_LOCK_MS,
            ),
          );
      const remainingMs =
        Date.parse(`${lockEndsAt.replace(" ", "T")}Z`) - Date.now();
      const retryAfterMinutes = Math.max(
        1,
        Math.ceil(remainingMs / 60_000),
      );

      await conn.rollback();
      return noStore(
        {
          error: `A payment is already in progress. Please try again after ${retryAfterMinutes} minute(s).`,
          code: "PAYMENT_IN_PROGRESS",
          retryAfterMinutes,
        },
        { status: 409 },
      );
    }

    /* Any old created/authorized row is expired: release it so it never keeps
       blocking a new attempt. */
    await conn.query(
      `UPDATE payments
          SET status = 'failed',
              failure_reason = 'Payment session timed out',
              updated_at = ?
        WHERE order_id = ?
          AND gateway = 'razorpay'
          AND status IN ('created', 'authorized')
          AND created_at <= ?`,
      [now, orderId, lockCutoff],
    );

    const total = toNumber(order.total) ?? 0;
    const fee = toNumber(order.razorpay_fee) ?? 0;
    const payable = Number((total + fee).toFixed(2));
    const amountPaise = Math.round(payable * 100);

    if (!Number.isFinite(amountPaise) || amountPaise < 100) {
      await conn.rollback();
      return apiError(
        400,
        "INVALID_AMOUNT",
        "This order amount cannot be paid online",
      );
    }

    const razorpayOrder = await razorpayRequest<RazorpayOrder>("/orders", {
      method: "POST",
      body: JSON.stringify({
        amount: amountPaise,
        currency: "INR",
        receipt: order.order_number,
        notes: {
          orderId: order.id,
          orderNumber: order.order_number,
          userId,
        },
      }),
    });

    if (
      !razorpayOrder.id ||
      Number(razorpayOrder.amount) !== amountPaise ||
      razorpayOrder.currency !== "INR"
    ) {
      await conn.rollback();
      return apiError(
        502,
        "RAZORPAY_ERROR",
        "Could not start the payment. Please try again.",
      );
    }

    const lockUntil = formatSqlDateTime(
      new Date(Date.now() + PAYMENT_LOCK_MS),
    );

    await conn.query(
      `UPDATE orders
          SET payment_lock_until = ?,
              payment_status = CASE
                WHEN payment_status = 'failed' THEN 'pending'
                ELSE payment_status
              END,
              updated_at = ?
        WHERE id = ?`,
      [lockUntil, now, orderId],
    );

    const paymentId = generateULID("pay");
    const createdAt = getCurrentDateTime();

    await conn.query(
      `INSERT INTO payments
              (id, order_id, gateway, gateway_order_id, amount, currency, status, created_at)
       VALUES (?, ?, 'razorpay', ?, ?, 'INR', 'created', ?)`,
      [paymentId, orderId, razorpayOrder.id, payable, createdAt],
    );

    await conn.commit();

    const payload: InitiatePaymentResponse = {
      ok: true,
      paymentId,
      razorpayOrderId: razorpayOrder.id,
      amount: amountPaise,
      currency: "INR",
      keyId: getRazorpayKeyId(),
      orderNumber: order.order_number,
      customer: {
        name: `${order.shipping_first_name} ${order.shipping_last_name ?? ""}`.trim(),
        email: order.shipping_email ?? "",
        contact: order.shipping_phone ?? "",
      },
    };

    return noStore(payload);
  } catch (err) {
    try {
      await conn.rollback();
    } catch {
      /* the transaction may already be closed */
    }

    if (err instanceof RazorpayApiError) {
      console.error("[USER ORDER PAY - POST] Razorpay error", err.status, err.message);
      return apiError(
        502,
        "RAZORPAY_ERROR",
        "Could not start the payment. Please try again.",
      );
    }

    console.error("[USER ORDER PAY - POST]", err);
    return apiError(500, "SERVER_ERROR", "Could not start the payment");
  } finally {
    conn.release();
  }
}
