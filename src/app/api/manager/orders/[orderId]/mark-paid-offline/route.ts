import { NextRequest } from "next/server";
import type { RowDataPacket } from "mysql2/promise";

import { getPool } from "../../../../../../lib/Database/main.db";
import JobQueueCheckJobs from "../../../../../../lib/JobQueue/JobQueue.checkJobs";
import type { MarkOrderPaidOfflineResponse } from "../../../../../../types/Order/Order.types";
import {
  apiError,
  invalidInput,
  noStore,
} from "../../../../../../utils/Api/apiResponse.util";
import { requireManager } from "../../../../../../utils/Auth/Auth.requireRole.util";
import { queueOrderInvoiceJob } from "../../../../../../utils/Invoice/invoiceQueue.util";
import { applyOfflinePayment } from "../../../../../../utils/Payment/paymentState.util";

interface InvoiceRow extends RowDataPacket {
  found: number;
}

/**
 * Marks an accepted, unpaid order as paid after the manager collected the
 * payment offline (for example a UPI transfer to the manager's bank account).
 *
 * @async
 * @function POST
 * @description Behind the manager guard. Calls `applyOfflinePayment()` in one
 *              short transaction: locks the order row first, refuses a refunded
 *              payment/order, an order that is not `accepted`, and a live
 *              `payment_lock_until`, then inserts one already-`captured`
 *              `payments` row with gateway `cash`, method `cash` and
 *              cash-prefixed gateway ids (`generateULID("cash")` instead of
 *              Razorpay ids), marks `orders.payment_status = 'paid'`, clears the
 *              lock and voids stale active Razorpay rows. No Razorpay call and
 *              no webhook take part. An already-paid order is answered `200`
 *              with no new row. After the payment is applied, the route queues
 *              the invoice job with `queueOrderInvoiceJob(pool, orderId)` and
 *              runs one `JobQueueCheckJobs()` pass so the invoice PDF is
 *              generated with `Method: Cash` and the `cash_...` reference;
 *              invoice and queue failures are logged and never fail the paid
 *              state.
 *
 * @param {NextRequest} _req - Unused HTTP request (no body is read)
 * @param {Object} context - Next.js route context
 * @param {Promise<{ orderId: string }>} context.params - Route parameters
 *              (`(await context.params).orderId`, trimmed to 10–40 characters)
 *
 * @returns {Promise<NextResponse>} JSON response with:
 *   - ok: always `true`
 *   - paymentStatus: `"paid"`
 *   - orderStatus: current `orders.order_status`
 *   - paidAt: payment time for this offline collection (or the existing value)
 *   - paymentId: local `payments.id` of the offline row (or the original)
 *   - paymentReference: `cash_...` gateway payment id (or the original)
 *   - hasInvoice: whether the order invoice row exists after the job pass
 *
 * @throws {400} `INVALID_INPUT` - `orderId` is shorter than 10 or longer than 40 characters
 * @throws {400} `INVALID_AMOUNT` - the order payable amount is not a positive number
 * @throws {401} Unauthorized - No session
 * @throws {403} Forbidden - Role below manager
 * @throws {404} `NOT_FOUND` - No such order
 * @throws {409} `PAYMENT_REFUNDED` - the payment or order is already refunded
 * @throws {409} `ORDER_NOT_PAYABLE` - the order is not `accepted` yet
 * @throws {409} `PAYMENT_IN_PROGRESS` - `orders.payment_lock_until` is still in
 *               the future (body carries `retryAfterMinutes`)
 * @throws {409} `PAYMENT_NOT_APPLIED` - the offline payment did not land
 * @throws {500} `SERVER_ERROR` - database failure while writing
 *
 * @description Workflow:
 *   1. Require a manager with `requireManager()`
 *   2. Trim `orderId` and reject when its length is outside 10–40 characters
 *   3. Initialize the database pool with `getPool()`
 *   4. Call `applyOfflinePayment()`; map `not_found` to 404, `invalid_amount`
 *      to 400, `refunded` / `order_not_payable` / `payment_in_progress` to 409
 *   5. On success (already paid or newly marked paid), ensure the invoice job
 *      exists with `queueOrderInvoiceJob(pool, orderId)`, then run one
 *      `JobQueueCheckJobs()` pass (failures logged only)
 *   6. Read whether the invoice row exists now
 *   7. Return 200 `no-store` JSON with the paid state, paidAt, payment ids and
 *      `hasInvoice`
 *   8. Return 500 `SERVER_ERROR` on database errors
 */
export async function POST(
  _req: NextRequest,
  context: { params: Promise<{ orderId: string }> },
) {
  const guard = await requireManager({
    label: "POST /api/manager/orders/[orderId]/mark-paid-offline",
    forbiddenMessage: "Only staff can mark an order as paid offline",
  });
  if (!guard.ok) return guard.response;

  const { orderId: rawOrderId } = await context.params;
  const orderId = rawOrderId.trim();

  if (orderId.length < 10 || orderId.length > 40) {
    return invalidInput({ orderId: ["A valid order id is required"] });
  }

  try {
    const pool = await getPool();
    const result = await applyOfflinePayment(pool, {
      orderId,
      collectedByUserId: guard.session.user.id ?? null,
    });

    if (!result.handled && result.reason === "not_found") {
      return apiError(404, "NOT_FOUND", "Order not found");
    }

    if (!result.handled && result.reason === "invalid_amount") {
      return apiError(
        400,
        "INVALID_AMOUNT",
        "This order amount cannot be marked paid offline",
      );
    }

    if (!result.handled) {
      return apiError(
        409,
        "PAYMENT_NOT_APPLIED",
        "Could not mark this order as paid",
      );
    }

    if (result.reason === "refunded") {
      return apiError(409, "PAYMENT_REFUNDED", "This payment has been refunded");
    }

    if (result.reason === "order_not_payable") {
      return apiError(
        409,
        "ORDER_NOT_PAYABLE",
        "Accept the order before marking it as paid offline",
      );
    }

    if (result.reason === "payment_in_progress") {
      return noStore(
        {
          error: `A payment is in progress for this order. Please mark it as paid offline after ${result.retryAfterMinutes ?? 1} minute(s).`,
          code: "PAYMENT_IN_PROGRESS",
          retryAfterMinutes: result.retryAfterMinutes ?? 1,
        },
        { status: 409 },
      );
    }

    /* Ensure the invoice exists for the paid order (idempotent with online
       verify and the webhook), then run one worker pass so the PDF is built at
       once. Invoice failures never fail the paid state. */
    await queueOrderInvoiceJob(pool, orderId);

    try {
      await JobQueueCheckJobs();
    } catch (jobErr) {
      console.error(
        "[MANAGER ORDER MARK PAID OFFLINE - POST] Could not process job queue",
        jobErr,
      );
    }

    const [invoiceRows] = await pool.query<InvoiceRow[]>(
      `SELECT 1 AS found
         FROM imagekit_files
        WHERE entity_type = 'order'
          AND file_purpose = 'order_invoice_pdf'
          AND entity_id = ?
        LIMIT 1`,
      [orderId],
    );

    const payload: MarkOrderPaidOfflineResponse = {
      ok: true,
      paymentStatus: "paid",
      orderStatus: result.orderStatus as MarkOrderPaidOfflineResponse["orderStatus"],
      paidAt: result.paidAt ?? null,
      paymentId: result.paymentId ?? null,
      paymentReference: result.paymentReference ?? null,
      hasInvoice: invoiceRows.length > 0,
    };
    return noStore(payload);
  } catch (err) {
    console.error("[MANAGER ORDER MARK PAID OFFLINE - POST]", err);
    return apiError(500, "SERVER_ERROR", "Could not mark the order as paid");
  }
}
