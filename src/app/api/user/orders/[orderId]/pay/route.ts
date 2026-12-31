import { NextRequest } from "next/server";
import type { Pool, RowDataPacket } from "mysql2/promise";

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
import {
  PAYMENT_LOCK_MS,
  paymentLockRetryMinutes,
} from "../../../../../../utils/Payment/paymentLock.util";
import { voidActivePayments } from "../../../../../../utils/Payment/paymentState.util";
import { checkRedemptionUsageLimit } from "../../../../../../utils/Discount/discountRedemption.util";

interface OwnOrderRow extends RowDataPacket {
  id: string;
  order_number: string;
  order_status: string;
  payment_status: string;
  payment_lock_until: string | null;
  grand_total_fee_included: number | string;
  shipping_first_name: string;
  shipping_last_name: string | null;
  shipping_email: string | null;
  shipping_phone: string | null;
}

interface AttemptPaymentRow extends RowDataPacket {
  id: string;
  order_id: string;
  status: string;
  gateway_order_id: string | null;
}

interface CountRow extends RowDataPacket {
  total: number | string;
}

interface LockRow extends RowDataPacket {
  payment_lock_until: string | null;
}

const ORDER_PAYABLE_SELECT = `SELECT id, order_number, order_status, payment_status,
              DATE_FORMAT(payment_lock_until, '%Y-%m-%d %H:%i:%s') AS payment_lock_until,
              grand_total_fee_included,
              shipping_first_name, shipping_last_name,
              shipping_email, shipping_phone
         FROM orders
        WHERE id = ? AND user_id = ?
        LIMIT 1
        FOR UPDATE`;

/**
 * Best-effort cleanup for a reserved payment attempt that will not hand out
 * checkout config. Runs in its own short transaction:
 *
 * - marks the reserved `payments` row `failed` (only while it is `created`),
 * - clears `orders.payment_lock_until` only when this attempt still owns the
 *   reservation lock and no other active payment row exists for the order.
 *
 * A cleanup failure is logged and never masks the original error; the
 * reservation lock then expires on its own.
 */
async function releaseReservedAttempt(
  pool: Pool,
  params: {
    paymentId: string;
    orderId: string;
    reservationLockUntil: string;
    reason: string;
  },
): Promise<void> {
  const conn = await pool.getConnection();

  try {
    await conn.beginTransaction();

    const [lockRows] = await conn.query<LockRow[]>(
      `SELECT DATE_FORMAT(payment_lock_until, '%Y-%m-%d %H:%i:%s') AS payment_lock_until
         FROM orders
        WHERE id = ?
        LIMIT 1
        FOR UPDATE`,
      [params.orderId],
    );

    const now = getCurrentDateTime();

    await conn.query(
      `UPDATE payments
          SET status = 'failed',
              failure_reason = ?,
              updated_at = ?
        WHERE id = ? AND status = 'created'`,
      [params.reason.slice(0, 500), now, params.paymentId],
    );

    if (lockRows[0]?.payment_lock_until === params.reservationLockUntil) {
      const [activeRows] = await conn.query<CountRow[]>(
        `SELECT COUNT(*) AS total
           FROM payments
          WHERE order_id = ?
            AND gateway = 'razorpay'
            AND status IN ('created', 'authorized')
            AND id <> ?`,
        [params.orderId, params.paymentId],
      );

      if (Number(activeRows[0]?.total ?? 0) === 0) {
        await conn.query(
          `UPDATE orders
              SET payment_lock_until = NULL,
                  updated_at = ?
            WHERE id = ? AND payment_lock_until = ?`,
          [now, params.orderId, params.reservationLockUntil],
        );
      }
    }

    await conn.commit();
  } catch (err) {
    try {
      await conn.rollback();
    } catch {
      /* the transaction may already be closed */
    }
    console.error(
      "[USER ORDER PAY - POST] Could not release reserved payment attempt",
      params.paymentId,
      err,
    );
  } finally {
    conn.release();
  }
}

/**
 * Starts a Razorpay payment for an accepted, unpaid order with the payment
 * lock (300 s Checkout timeout + 30 s server buffer = 330 s).
 *
 * @async
 * @function POST
 * @description Runs in two short transactions with the Razorpay call in
 *              between, so no database transaction or row lock is held while
 *              the external API is in flight.
 *
 *              **Phase A — reserve:** locks the order row (`FOR UPDATE`),
 *              refuses while `orders.payment_lock_until` is in the future
 *              (`409 PAYMENT_IN_PROGRESS`), checks the order's coupon redemption
 *              usage limit (`checkRedemptionUsageLimit`, `409 DISCOUNT_UNAVAILABLE`
 *              when the coupon has reached its total or per-user limit), marks
 *              every `created`/`authorized`
 *              payment row `failed` with reason "Payment session timed out",
 *              generates `payments.id` with `generateULID("pay")`, reserves
 *              `orders.payment_lock_until` to the payment lock deadline
 *              (5.5 minutes ahead: 300 s Checkout timeout + 30 s buffer) and
 *              inserts one
 *              `payments` row as `created` with `gateway_order_id = NULL`, then
 *              commits and releases the connection.
 *
 *              **Razorpay call:** `POST /orders` for the payable amount
 *              (`grand_total_fee_included`, in paise, currency `INR`) with
 *              `receipt = paymentId` (one new Razorpay order per attempt so a
 *              retry never hits a duplicate receipt) and notes
 *              `orderId`/`orderNumber`/`userId`/`paymentId`. `razorpayRequest`
 *              has a bounded timeout (`RAZORPAY_REQUEST_TIMEOUT_MS`, default
 *              15 s) and maps timeouts / network errors to `RazorpayApiError`.
 *
 *              **Phase B — finalize:** locks the order row and the payment row
 *              again, checks that the payment row is still `created`, the order
 *              is still `accepted` and unpaid, and `payment_lock_until` still
 *              equals the reservation value this attempt wrote. When valid, it
 *              writes `gateway_order_id = razorpayOrder.id`, refreshes
 *              `payment_lock_until` to the payment lock deadline, moves
 *              `payment_status`
 *              from `failed` to `pending` and commits.
 *
 *              **Failure / orphan handling:** if Razorpay fails, times out,
 *              returns a mismatched id/amount/currency, or the attempt was
 *              cancelled, closed or superseded while Razorpay was working, the
 *              reserved row is marked `failed`, the reservation lock is cleared
 *              only when this attempt still owns it and no other active payment
 *              exists, and a structured warning with `orderId`, `orderNumber`,
 *              `paymentId`/`receipt` and `razorpayOrderId` (when known) is
 *              logged for manual reconciliation (no automatic refund or
 *              reconciliation tool).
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
 *   - amount: payable amount in paise (`grand_total_fee_included`)
 *   - currency: always `INR`
 *   - keyId: `RAZORPAY_KEY_ID` for checkout
 *   - orderNumber: `orders.order_number`
 *   - customer: `{ name, email, contact }` from the order shipping snapshot
 *
 * @throws {400} `INVALID_INPUT` - `orderId` is shorter than 10 or longer than 40 characters
 * @throws {400} `INVALID_AMOUNT` - payable amount in paise is below 100 or not finite
 * @throws {401} Unauthorized - no active session or no session user id
 * @throws {403} `PAYMENT_GATEWAY_DISABLED` - the `backend:payment` toggle is off
 * @throws {404} `NOT_FOUND` - no order with this id belongs to this shopper
 * @throws {409} `ORDER_ALREADY_PAID` - `orders.payment_status` is already `paid`
 * @throws {409} `ORDER_NOT_PAYABLE` - `orders.order_status` is not `accepted`
 * @throws {409} `PAYMENT_IN_PROGRESS` - `orders.payment_lock_until` is still in the future (body carries `retryAfterMinutes`)
 * @throws {409} `DISCOUNT_UNAVAILABLE` - the order's coupon redemption reached its total or per-user limit (body carries `reason`)
 * @throws {409} `PAYMENT_NOT_APPLIED` - the reserved attempt was cancelled before finalizing
 * @throws {500} `SERVER_ERROR` - database failure while reserving, finalizing or releasing the attempt
 * @throws {502} `RAZORPAY_ERROR` - Razorpay order creation failed, timed out or returned a different id, amount or currency
 *
 * @description Workflow:
 *   1. Require an active session with `requireAuth()` and read the trusted `userId`
 *   2. Trim `orderId` and reject when its length is outside 10–40 characters
 *   3. Initialize the database pool with `getPool()` and check the `backend:payment` toggle (403 when off)
 *   4. Phase A (short transaction): lock the user's order row with `FOR UPDATE`; answer 404 when missing, 409 `ORDER_ALREADY_PAID` when paid, 409 `ORDER_NOT_PAYABLE` when not `accepted`, and 409 `PAYMENT_IN_PROGRESS` with `retryAfterMinutes` while the lock is in the future
 *   5. Check the order's coupon redemption usage limit with `checkRedemptionUsageLimit`; roll back and refuse with 409 `DISCOUNT_UNAVAILABLE` carrying `reason` and the removal message when the limit is reached
 *   6. Void stale `created`/`authorized` rows ("Payment session timed out"), read payable from `grand_total_fee_included`, convert to paise, and refuse with 400 `INVALID_AMOUNT` below 100 paise
 *   7. Generate `payments.id` with `generateULID("pay")` once for this attempt, set `orders.payment_lock_until` to the reservation deadline (payment lock deadline, 5.5 minutes ahead), insert one `payments` row as `created` with `gateway_order_id = NULL`, and commit
 *   8. Release the connection; call Razorpay `POST /orders` with `amount`, `currency = "INR"`, `receipt = paymentId` and notes `orderId`/`orderNumber`/`userId`/`paymentId` (bounded timeout)
 *   9. Refuse with 502 when the returned id, amount or currency does not match; mark the attempt failed, release the lock only when safe, and log the orphan with `razorpayOrderId`
 *   10. Phase B (short transaction): lock the order row and the payment row with `FOR UPDATE`; check the payment row is still `created`, the order is still `accepted` and unpaid, and `payment_lock_until` still equals the reservation value
 *   11. When the attempt is dead (cancelled, order closed/paid, or superseded), mark the row `failed`, clear the lock only when this attempt still owns it, commit, log the orphan Razorpay order and answer 409 `ORDER_ALREADY_PAID` / `ORDER_NOT_PAYABLE` / `PAYMENT_IN_PROGRESS` / `PAYMENT_NOT_APPLIED` (never checkout config)
 *   12. When valid: write `gateway_order_id = razorpayOrder.id`, refresh `payment_lock_until` to the payment lock deadline, reset `payment_status` from `failed` to `pending`, update `updated_at`, and commit
 *   13. Return 200 `no-store` JSON with payment id, Razorpay order id, amount in paise, currency, public key id, order number and customer prefill
 *   14. On Razorpay or finalize failure, run `releaseReservedAttempt()`, log structured identifiers, and answer 502 `RAZORPAY_ERROR` for Razorpay errors or 500 `SERVER_ERROR` for other failures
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

  const paymentId = generateULID("pay");
  let order: OwnOrderRow | null = null;
  let reservationLockUntil = "";
  let amountPaise = 0;

  /* ---------------- Phase A — reserve the attempt ---------------------- */
  const reserveConn = await pool.getConnection();

  try {
    await reserveConn.beginTransaction();

    const [orderRows] = await reserveConn.query<OwnOrderRow[]>(
      ORDER_PAYABLE_SELECT,
      [orderId, userId],
    );
    const reservedOrder = orderRows[0];

    if (!reservedOrder) {
      await reserveConn.rollback();
      return apiError(404, "NOT_FOUND", "Order not found");
    }

    if (reservedOrder.payment_status === "paid") {
      await reserveConn.rollback();
      return apiError(409, "ORDER_ALREADY_PAID", "This order is already paid");
    }

    if (reservedOrder.order_status !== "accepted") {
      await reserveConn.rollback();
      return apiError(
        409,
        "ORDER_NOT_PAYABLE",
        "This order is not ready for payment",
      );
    }

    const now = getCurrentDateTime();
    const retryAfterMinutes = paymentLockRetryMinutes(
      reservedOrder.payment_lock_until,
      now,
    );

    if (retryAfterMinutes !== null) {
      await reserveConn.rollback();
      return noStore(
        {
          error: `A payment is already in progress. Please try again after ${retryAfterMinutes} minute(s).`,
          code: "PAYMENT_IN_PROGRESS",
          retryAfterMinutes,
        },
        { status: 409 },
      );
    }

    const usageLimit = await checkRedemptionUsageLimit(reserveConn, {
      orderId,
    });
    if (!usageLimit.ok) {
      await reserveConn.rollback();
      return noStore(
        {
          error: usageLimit.message,
          code: "DISCOUNT_UNAVAILABLE",
          reason: usageLimit.reason,
        },
        { status: 409 },
      );
    }

    /* The order lock is free, so every live-looking payment row is stale:
       release it before the new attempt starts. */
    await voidActivePayments(
      reserveConn,
      orderId,
      "Payment session timed out",
      now,
    );

    const payableValue = Number(
      (toNumber(reservedOrder.grand_total_fee_included) ?? 0).toFixed(2),
    );
    const amountPaiseValue = Math.round(payableValue * 100);

    if (!Number.isFinite(amountPaiseValue) || amountPaiseValue < 100) {
      await reserveConn.rollback();
      return apiError(
        400,
        "INVALID_AMOUNT",
        "This order amount cannot be paid online",
      );
    }

    /* Reservation lock: short-lived ownership of the attempt while Razorpay
       creates the order. It also stops a second Pay click from starting
       another attempt during the external call. */
    const reservationLock = formatSqlDateTime(
      new Date(Date.now() + PAYMENT_LOCK_MS),
    );

    await reserveConn.query(
      `UPDATE orders
          SET payment_lock_until = ?,
              updated_at = ?
        WHERE id = ?`,
      [reservationLock, now, orderId],
    );

    await reserveConn.query(
      `INSERT INTO payments
              (id, order_id, gateway, gateway_order_id, amount, currency, status, created_at)
       VALUES (?, ?, 'razorpay', NULL, ?, 'INR', 'created', ?)`,
      [paymentId, orderId, payableValue, getCurrentDateTime()],
    );

    await reserveConn.commit();

    order = reservedOrder;
    reservationLockUntil = reservationLock;
    amountPaise = amountPaiseValue;
  } catch (err) {
    try {
      await reserveConn.rollback();
    } catch {
      /* the transaction may already be closed */
    }
    console.error("[USER ORDER PAY - POST] Could not reserve payment attempt", {
      orderId,
      paymentId,
      error: err instanceof Error ? err.message : String(err),
    });
    return apiError(500, "SERVER_ERROR", "Could not start the payment");
  } finally {
    reserveConn.release();
  }

  if (!order) {
    return apiError(500, "SERVER_ERROR", "Could not start the payment");
  }

  /* ---------------- Razorpay call (no DB transaction held) ------------- */
  let razorpayOrder: RazorpayOrder;

  try {
    razorpayOrder = await razorpayRequest<RazorpayOrder>("/orders", {
      method: "POST",
      body: JSON.stringify({
        amount: amountPaise,
        currency: "INR",
        /* Razorpay treats `receipt` as an idempotency key: it must be unique
           per request. The order number repeats on every retry, so the
           per-attempt payment id is used instead. */
        receipt: paymentId,
        notes: {
          orderId: order.id,
          orderNumber: order.order_number,
          userId,
          paymentId,
        },
      }),
    });
  } catch (err) {
    await releaseReservedAttempt(pool, {
      paymentId,
      orderId,
      reservationLockUntil,
      reason: "Razorpay order creation failed",
    });

    if (err instanceof RazorpayApiError) {
      console.error("[USER ORDER PAY - POST] Razorpay error", {
        stage: "create_order",
        orderId,
        orderNumber: order.order_number,
        paymentId,
        receipt: paymentId,
        status: err.status,
        ambiguousOrphanRisk: err.status === 504,
        message: err.message,
      });
      return apiError(
        502,
        "RAZORPAY_ERROR",
        "Could not start the payment. Please try again.",
      );
    }

    console.error(
      "[USER ORDER PAY - POST] Unexpected error while creating Razorpay order",
      { orderId, orderNumber: order.order_number, paymentId },
      err,
    );
    return apiError(500, "SERVER_ERROR", "Could not start the payment");
  }

  if (
    !razorpayOrder.id ||
    Number(razorpayOrder.amount) !== amountPaise ||
    razorpayOrder.currency !== "INR"
  ) {
    await releaseReservedAttempt(pool, {
      paymentId,
      orderId,
      reservationLockUntil,
      reason: "Razorpay order did not match the request",
    });

    console.error(
      "[USER ORDER PAY - POST] Razorpay order mismatch; orphan logged",
      {
        stage: "validate_order",
        orderId,
        orderNumber: order.order_number,
        paymentId,
        receipt: paymentId,
        razorpayOrderId: razorpayOrder.id ?? null,
        expectedAmountPaise: amountPaise,
        returnedAmount: razorpayOrder.amount ?? null,
        returnedCurrency: razorpayOrder.currency ?? null,
      },
    );

    return apiError(
      502,
      "RAZORPAY_ERROR",
      "Could not start the payment. Please try again.",
    );
  }

  /* ---------------- Phase B — finalize the attempt ---------------------- */
  const finalizeConn = await pool.getConnection();

  try {
    await finalizeConn.beginTransaction();

    /* Same lock order as pay/cancel/verify: order row first, then payment. */
    const [orderRows] = await finalizeConn.query<OwnOrderRow[]>(
      ORDER_PAYABLE_SELECT,
      [orderId, userId],
    );
    const currentOrder = orderRows[0];

    const [paymentRows] = await finalizeConn.query<AttemptPaymentRow[]>(
      `SELECT id, order_id, status, gateway_order_id
         FROM payments
        WHERE id = ?
        LIMIT 1
        FOR UPDATE`,
      [paymentId],
    );
    const attempt = paymentRows[0];

    const now = getCurrentDateTime();
    const ownsLock =
      currentOrder !== undefined &&
      currentOrder.payment_lock_until === reservationLockUntil;

    if (
      currentOrder &&
      attempt &&
      currentOrder.order_status === "accepted" &&
      currentOrder.payment_status !== "paid" &&
      ownsLock &&
      attempt.status === "created"
    ) {
      const finalLockUntil = formatSqlDateTime(
        new Date(Date.now() + PAYMENT_LOCK_MS),
      );

      await finalizeConn.query(
        `UPDATE orders
            SET payment_lock_until = ?,
                payment_status = CASE
                  WHEN payment_status = 'failed' THEN 'pending'
                  ELSE payment_status
                END,
                updated_at = ?
          WHERE id = ?`,
        [finalLockUntil, now, orderId],
      );

      await finalizeConn.query(
        `UPDATE payments
            SET gateway_order_id = ?,
                updated_at = ?
          WHERE id = ? AND status = 'created'`,
        [razorpayOrder.id, now, paymentId],
      );

      await finalizeConn.commit();

      const payload: InitiatePaymentResponse = {
        ok: true,
        paymentId,
        razorpayOrderId: razorpayOrder.id,
        amount: amountPaise,
        currency: "INR",
        keyId: getRazorpayKeyId(),
        orderNumber: currentOrder.order_number,
        customer: {
          name: `${currentOrder.shipping_first_name} ${currentOrder.shipping_last_name ?? ""}`.trim(),
          email: currentOrder.shipping_email ?? "",
          contact: currentOrder.shipping_phone ?? "",
        },
      };

      return noStore(payload);
    }

    /* The attempt is dead: the shopper cancelled checkout, the order closed
       or was paid, or a newer attempt took over while Razorpay was working.
       Mark the row failed, release our lock only when we still own it, commit
       the failure state, and log the orphan Razorpay order. No checkout
       config is returned. */
    if (attempt?.status === "created") {
      await finalizeConn.query(
        `UPDATE payments
            SET status = 'failed',
                failure_reason = 'Payment attempt no longer valid',
                updated_at = ?
          WHERE id = ? AND status = 'created'`,
        [now, paymentId],
      );
    }

    if (ownsLock) {
      await finalizeConn.query(
        `UPDATE orders
            SET payment_lock_until = NULL,
                updated_at = ?
          WHERE id = ? AND payment_lock_until = ?`,
        [now, orderId, reservationLockUntil],
      );
    }

    await finalizeConn.commit();

    console.warn(
      "[USER ORDER PAY - POST] Orphan Razorpay order: attempt not finalized",
      {
        stage: "finalize_attempt",
        orderId,
        orderNumber: order.order_number,
        paymentId,
        receipt: paymentId,
        razorpayOrderId: razorpayOrder.id,
        orderStatus: currentOrder?.order_status ?? null,
        orderPaymentStatus: currentOrder?.payment_status ?? null,
        attemptStatus: attempt?.status ?? null,
        ownsLock,
      },
    );

    if (!currentOrder) {
      return apiError(404, "NOT_FOUND", "Order not found");
    }

    if (currentOrder.payment_status === "paid") {
      return apiError(409, "ORDER_ALREADY_PAID", "This order is already paid");
    }

    if (currentOrder.order_status !== "accepted") {
      return apiError(
        409,
        "ORDER_NOT_PAYABLE",
        "This order is not ready for payment",
      );
    }

    if (!ownsLock) {
      return noStore(
        {
          error:
            "A payment is already in progress. Please try again after 1 minute(s).",
          code: "PAYMENT_IN_PROGRESS",
          retryAfterMinutes: 1,
        },
        { status: 409 },
      );
    }

    return apiError(
      409,
      "PAYMENT_NOT_APPLIED",
      "Could not start the payment. Please try again.",
    );
  } catch (err) {
    try {
      await finalizeConn.rollback();
    } catch {
      /* the transaction may already be closed */
    }

    console.error(
      "[USER ORDER PAY - POST] Razorpay order created but finalize failed (orphan logged)",
      {
        stage: "finalize_attempt",
        orderId,
        orderNumber: order.order_number,
        paymentId,
        receipt: paymentId,
        razorpayOrderId: razorpayOrder.id,
        amountPaise,
        error: err instanceof Error ? err.message : String(err),
      },
    );

    await releaseReservedAttempt(pool, {
      paymentId,
      orderId,
      reservationLockUntil,
      reason: "Could not finalize the payment",
    });

    return apiError(500, "SERVER_ERROR", "Could not start the payment");
  } finally {
    finalizeConn.release();
  }
}
