import { NextRequest } from "next/server";
import type { RowDataPacket } from "mysql2/promise";
import { z } from "zod";

import { getPool } from "../../../../../../lib/Database/main.db";
import { insertJob } from "../../../../../../lib/JobQueue/JobInsert.util";
import JobQueueCheckJobs from "../../../../../../lib/JobQueue/JobQueue.checkJobs";
import { CREATE_USER_ORDER_INVOICE } from "../../../../../../lib/JobQueue/Jobs.util";
import type { VerifyPaymentResponse } from "../../../../../../types/Order/Order.types";
import {
  apiError,
  invalidInput,
  noStore,
} from "../../../../../../utils/Api/apiResponse.util";
import { requireAuth } from "../../../../../../utils/Auth/Auth.requireRole.util";
import { buildOrderInvoiceSnapshot } from "../../../../../../utils/Invoice/invoiceSnapshot.util";
import {
  applyCapturedPayment,
  applyFailedPayment,
} from "../../../../../../utils/Payment/paymentState.util";
import {
  razorpayRequest,
  RazorpayApiError,
  unixSecondsToSqlDateTime,
  verifyCheckoutSignature,
  type RazorpayPayment,
} from "../../../../../../utils/Payment/razorpay.util";

/**
 * Validates the Razorpay checkout fields sent to the verify endpoint
 *
 * @description Trims each field and enforces the length caps: order id and
 *              payment id 1–255 characters, signature 1–500 characters.
 */
const verifyBodySchema = z.object({
  razorpayOrderId: z.string().trim().min(1).max(255),
  razorpayPaymentId: z.string().trim().min(1).max(255),
  razorpaySignature: z.string().trim().min(1).max(500),
});

interface OwnOrderRow extends RowDataPacket {
  id: string;
  order_number: string;
  order_status: string;
  payment_status: string;
}

interface PaymentRow extends RowDataPacket {
  id: string;
  order_id: string;
  gateway_order_id: string | null;
  gateway_payment_id: string | null;
  amount: number | string;
  currency: string;
  status: string;
}

/**
 * Verifies a Razorpay checkout payment and marks the order paid.
 *
 * @async
 * @function POST
 * @description Checks the checkout HMAC signature, then fetches the payment
 *              from Razorpay's API to confirm order id, amount and currency;
 *              an `authorized` payment is captured before it is accepted. On
 *              success the same `payments` row becomes `captured` and
 *              `orders.payment_status` becomes `paid`. The call is idempotent
 *              when the webhook already marked the order paid. After the
 *              payment is applied, the order's invoice snapshot is built,
 *              queued with `insertJob(CREATE_USER_ORDER_INVOICE, payload)` and
 *              one `JobQueueCheckJobs()` pass runs so the invoice job starts at
 *              once; invoice and queue failures are logged and never fail the
 *              verified payment.
 *
 * @param {NextRequest} req - The incoming HTTP request with a JSON body
 * @param {Object} context - Next.js route context
 * @param {Promise<{ orderId: string }>} context.params - Route parameters
 *              (`(await context.params).orderId`, trimmed to 10–40 characters)
 *
 * @body {string} razorpayOrderId - Razorpay order id from checkout (trimmed, 1–255 chars)
 * @body {string} razorpayPaymentId - Razorpay payment id from checkout (trimmed, 1–255 chars)
 * @body {string} razorpaySignature - Razorpay checkout signature (trimmed, 1–500 chars)
 *
 * @returns {Promise<NextResponse>} JSON response with:
 *   - ok: always `true`
 *   - paymentStatus: `"paid"`
 *   - orderStatus: current `orders.order_status`
 *
 * @throws {400} `INVALID_INPUT` - `orderId` is shorter than 10 or longer than 40 characters
 * @throws {400} Validation failed - body does not match `verifyBodySchema` (body carries `details.fieldErrors`)
 * @throws {400} `INVALID_SIGNATURE` - checkout HMAC signature does not match
 * @throws {401} Unauthorized - no active session or no session user id
 * @throws {404} `NOT_FOUND` - no order with this id belongs to this shopper
 * @throws {404} `PAYMENT_NOT_FOUND` - no `payments` row matches this order and Razorpay order id
 * @throws {409} `PAYMENT_FAILED` - Razorpay reports the payment as `failed` (payment and unpaid order marked failed)
 * @throws {409} `PAYMENT_MISMATCH` - Razorpay payment belongs to a different order id
 * @throws {409} `PAYMENT_AMOUNT_MISMATCH` - Razorpay amount in paise differs from the stored payment amount
 * @throws {409} `PAYMENT_CURRENCY_MISMATCH` - Razorpay currency differs from the stored payment currency
 * @throws {409} `PAYMENT_NOT_CAPTURED` - final Razorpay status is not `captured`
 * @throws {409} `PAYMENT_NOT_APPLIED` - captured update did not land or the order is not paid
 * @throws {500} `SERVER_ERROR` - database failure while reading or updating payment and order rows
 * @throws {502} `RAZORPAY_ERROR` - Razorpay payment fetch or capture request failed
 *
 * @description Workflow:
 *   1. Require an active session with `requireAuth()` and read the trusted `userId`
 *   2. Trim `orderId` and reject when its length is outside 10–40 characters
 *   3. Parse the JSON body with `verifyBodySchema`; invalid input returns 400 Validation failed with flattened field errors
 *   4. Verify the checkout HMAC signature with `verifyCheckoutSignature(razorpayOrderId, razorpayPaymentId, razorpaySignature)` using `RAZORPAY_KEY_SECRET`; answer 400 `INVALID_SIGNATURE` on mismatch
 *   5. Initialize the database pool with `getPool()`
 *   6. Select the user's order; answer 404 `NOT_FOUND` when missing
 *   7. Select the `payments` row by `order_id` and `gateway_order_id = razorpayOrderId`; answer 404 `PAYMENT_NOT_FOUND` when missing
 *   8. Return 200 immediately when the payment is already `captured` and the order `payment_status = 'paid'`
 *   9. Fetch the payment from Razorpay `GET /payments/{razorpayPaymentId}`
 *   10. When Razorpay status is `failed`, mark the payment failed and keep the unpaid order `pending` with `applyFailedPayment`, then answer 409 `PAYMENT_FAILED`
 *   11. Validate Razorpay `order_id`, amount in paise and currency against the stored payment; answer 409 on each mismatch
 *   12. When Razorpay status is `authorized`, capture it with `POST /payments/{id}/capture` for the same amount and currency
 *   13. Refuse with 409 `PAYMENT_NOT_CAPTURED` when the final status is not `captured`
 *   14. Call `applyCapturedPayment` inside its transaction: mark the same `payments` row `captured` with gateway payment id, signature, method, raw response and `paid_at`, set `orders.payment_status = 'paid'`, and write `PAYMENT_CAPTURED` audit when the order changed
 *   15. Refuse with 409 `PAYMENT_NOT_APPLIED` when the update did not land or the order is not paid
 *   16. Build the immutable invoice snapshot with `buildOrderInvoiceSnapshot(pool, orderId)`
 *   17. Queue the invoice job with `insertJob(CREATE_USER_ORDER_INVOICE, snapshot)`; log a failed insert without failing the verified payment
 *   18. Run one `JobQueueCheckJobs()` worker pass so the invoice job starts at once; log a worker failure without failing the response
 *   19. Return 200 `no-store` JSON with `paymentStatus = "paid"` and the current `order_status`
 *   20. Return 502 `RAZORPAY_ERROR` on Razorpay API errors and 500 `SERVER_ERROR` on database errors
 *   21. Note: the early idempotent return (step 8) does not enqueue a second invoice job
 */
export async function POST(
  req: NextRequest,
  context: { params: Promise<{ orderId: string }> },
) {
  const guard = await requireAuth({
    label: "POST /api/user/orders/[orderId]/verify",
  });
  if (!guard.ok) return guard.response;

  const userId = guard.session.user.id;
  if (!userId) {
    return apiError(401, "UNAUTHORIZED", "Sign in to verify the payment");
  }

  const { orderId: rawOrderId } = await context.params;
  const orderId = rawOrderId.trim();

  if (orderId.length < 10 || orderId.length > 40) {
    return apiError(400, "INVALID_INPUT", "A valid order id is required");
  }

  const body = await req.json().catch(() => null);
  const parsed = verifyBodySchema.safeParse(body);
  if (!parsed.success) {
    return invalidInput(parsed.error.flatten().fieldErrors);
  }

  const { razorpayOrderId, razorpayPaymentId, razorpaySignature } = parsed.data;

  if (
    !verifyCheckoutSignature(
      razorpayOrderId,
      razorpayPaymentId,
      razorpaySignature,
    )
  ) {
    return apiError(400, "INVALID_SIGNATURE", "Payment verification failed");
  }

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

    const [paymentRows] = await pool.query<PaymentRow[]>(
      `SELECT id, order_id, gateway_order_id, gateway_payment_id,
              amount, currency, status
         FROM payments
        WHERE order_id = ? AND gateway_order_id = ?
        LIMIT 1`,
      [orderId, razorpayOrderId],
    );
    const payment = paymentRows[0];

    if (!payment) {
      return apiError(
        404,
        "PAYMENT_NOT_FOUND",
        "No payment is pending for this order",
      );
    }

    /* The webhook already confirmed it; return the same success. */
    if (payment.status === "captured" && order.payment_status === "paid") {
      const payload: VerifyPaymentResponse = {
        ok: true,
        paymentStatus: "paid",
        orderStatus: order.order_status as VerifyPaymentResponse["orderStatus"],
      };
      return noStore(payload);
    }

    /* Double-check with Razorpay itself, not only the signature. */
    let verifiedPayment = await razorpayRequest<RazorpayPayment>(
      `/payments/${encodeURIComponent(razorpayPaymentId)}`,
    );

    if (verifiedPayment.status === "failed") {
      await applyFailedPayment(pool, {
        gatewayOrderId: razorpayOrderId,
        gatewayPaymentId: verifiedPayment.id,
        failureReason:
          verifiedPayment.error_description ??
          verifiedPayment.error_code ??
          "Payment failed",
        rawResponse: verifiedPayment,
        source: "verify",
      });
      return apiError(
        409,
        "PAYMENT_FAILED",
        "The payment failed. Please try again.",
      );
    }

    if (verifiedPayment.order_id !== razorpayOrderId) {
      return apiError(
        409,
        "PAYMENT_MISMATCH",
        "This payment does not belong to this order",
      );
    }

    const expectedPaise = Math.round(Number(payment.amount) * 100);
    if (Number(verifiedPayment.amount) !== expectedPaise) {
      return apiError(
        409,
        "PAYMENT_AMOUNT_MISMATCH",
        "The paid amount does not match this order",
      );
    }

    if (verifiedPayment.currency !== payment.currency) {
      return apiError(
        409,
        "PAYMENT_CURRENCY_MISMATCH",
        "The payment currency does not match this order",
      );
    }

    if (verifiedPayment.status === "authorized") {
      verifiedPayment = await razorpayRequest<RazorpayPayment>(
        `/payments/${encodeURIComponent(verifiedPayment.id)}/capture`,
        {
          method: "POST",
          body: JSON.stringify({
            amount: verifiedPayment.amount,
            currency: verifiedPayment.currency,
          }),
        },
      );
    }

    if (verifiedPayment.status !== "captured") {
      return apiError(
        409,
        "PAYMENT_NOT_CAPTURED",
        "The payment is not complete yet",
      );
    }

    const result = await applyCapturedPayment(pool, {
      gatewayOrderId: razorpayOrderId,
      gatewayPaymentId: verifiedPayment.id,
      amountPaise: Number(verifiedPayment.amount),
      currency: verifiedPayment.currency,
      method: verifiedPayment.method ?? null,
      signature: razorpaySignature,
      paidAt: unixSecondsToSqlDateTime(verifiedPayment.created_at),
      rawResponse: verifiedPayment,
      source: "verify",
    });

    if (!result.handled || result.orderPaymentStatus !== "paid") {
      return apiError(
        409,
        "PAYMENT_NOT_APPLIED",
        "Could not verify the payment for this order",
      );
    }

    /* Payment is captured: freeze the invoice snapshot and queue the job that
       renders it, uploads the page images to ImageKit and stores the invoice. */
    try {
      const invoiceSnapshot = await buildOrderInvoiceSnapshot(pool, orderId);
      const inserted = await insertJob(
        CREATE_USER_ORDER_INVOICE,
        invoiceSnapshot as unknown as Record<string, unknown>,
      );
      if (!inserted.success) {
        console.error(
          "[USER ORDER VERIFY - POST] Could not queue invoice job",
          inserted.error,
        );
      }
    } catch (invoiceErr) {
      console.error(
        "[USER ORDER VERIFY - POST] Could not prepare invoice job",
        invoiceErr,
      );
    }

    /* Run one worker pass right after the payment is verified, so the queued
       invoice job starts without waiting for another trigger. A worker failure
       must never fail the verified payment response. */
    try {
      await JobQueueCheckJobs();
    } catch (jobErr) {
      console.error(
        "[USER ORDER VERIFY - POST] Could not process job queue",
        jobErr,
      );
    }

    const payload: VerifyPaymentResponse = {
      ok: true,
      paymentStatus: "paid",
      orderStatus: order.order_status as VerifyPaymentResponse["orderStatus"],
    };
    return noStore(payload);
  } catch (err) {
    if (err instanceof RazorpayApiError) {
      console.error(
        "[USER ORDER VERIFY - POST] Razorpay error",
        err.status,
        err.message,
      );
      return apiError(
        502,
        "RAZORPAY_ERROR",
        "Could not confirm the payment with Razorpay. Please try again.",
      );
    }

    console.error("[USER ORDER VERIFY - POST]", err);
    return apiError(500, "SERVER_ERROR", "Could not verify the payment");
  }
}
