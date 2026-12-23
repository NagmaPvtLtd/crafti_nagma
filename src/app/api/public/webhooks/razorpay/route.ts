import { NextRequest } from "next/server";

import { getPool } from "../../../../../lib/Database/main.db";
import { noStore } from "../../../../../utils/Api/apiResponse.util";
import { queueOrderInvoiceJob } from "../../../../../utils/Invoice/invoiceQueue.util";
import {
  applyCapturedPayment,
  applyFailedPayment,
} from "../../../../../utils/Payment/paymentState.util";
import {
  unixSecondsToSqlDateTime,
  verifyWebhookSignature,
} from "../../../../../utils/Payment/razorpay.util";

type WebhookPayment = {
  id?: string;
  order_id?: string | null;
  amount?: number;
  currency?: string;
  method?: string | null;
  error_code?: string | null;
  error_description?: string | null;
  created_at?: number;
};

type WebhookEvent = {
  event?: string;
  payload?: {
    payment?: { entity?: WebhookPayment };
    order?: { entity?: { id?: string; amount_paid?: number } };
  };
};

/**
 * Receives a Razorpay webhook, verifies its signature, and syncs payment state.
 *
 * @async
 * @function POST
 * @description Public route (no session check exists; the signature is the
 *              authenticity check). Verifies `X-Razorpay-Signature` with
 *              `RAZORPAY_WEBHOOK_SECRET` against the raw request body, then
 *              handles `payment.captured`, `order.paid` and `payment.failed`,
 *              updating `payments` and `orders` through the shared
 *              payment-state helpers. Capture events must carry a non-empty
 *              `currency` and a positive integer `amount`; a missing or invalid
 *              value is logged and ignored (still 200). Refunds are manual UPI
 *              refunds and are not handled by the Razorpay webhook.
 *              This is the independent second check beside the browser verify
 *              call: whichever lands first marks the order paid, and the other
 *              is idempotent. A valid event always answers 200 so Razorpay stops
 *              retrying; a database failure answers 500 so Razorpay retries.
 *
 * @param {NextRequest} req - The incoming HTTP request with the raw webhook body
 *
 * @returns {Promise<NextResponse>} JSON response with:
 *   - ok: always `true` for an accepted event
 *
 * @throws {400} Missing `x-razorpay-signature` header
 * @throws {400} Invalid webhook signature
 * @throws {400} Invalid JSON body
 * @throws {500} Webhook secret is not configured (`verifyWebhookSignature` throws)
 * @throws {500} `Webhook handling failed` - database or payment-state helper failure; lets Razorpay retry
 *
 * @description Workflow:
 *   1. Read the raw body with `req.text()` and the `x-razorpay-signature` header; answer 400 when the header is missing
 *   2. Verify the HMAC-SHA256 signature against the raw body with `verifyWebhookSignature` and `RAZORPAY_WEBHOOK_SECRET`; answer 500 when the secret is not configured and 400 when invalid
 *   3. Parse the JSON body as an event; answer 400 on invalid JSON
 *   4. Initialize the database pool with `getPool()`
 *   5. Read `payload.payment.entity`
 *   6. For `payment.captured` or `order.paid`, require payment `id`, `order_id`, a non-empty string `currency` and a positive integer `amount`; an event without them is logged and ignored (200, no writes). Then call `applyCapturedPayment` (matches the stored payment by `gateway_order_id`, checks the state guard and exact amount/currency, marks `payments` `captured` and order `payment_status = 'paid'`, writes `PAYMENT_CAPTURED` audit when the order changed). A refunded payment/order or a non-`accepted` unpaid order is ignored with a warning, no row change, no audit row and no invoice job; the route still answers 200. An already-paid order stays idempotent; a second captured payment for that order is stored as `captured` on its own row, logged and audited as `PAYMENT_DUPLICATE_CAPTURED` for manual refund, and no invoice job is queued. On a real capture, call idempotent `queueOrderInvoiceJob(pool, orderId)` so the invoice job is queued even when the webhook wins the race with the browser verify call; an actual queue failure throws so the route answers 500 and Razorpay retries, while “already exists/queued” is treated as success
 *   7. For `payment.failed`, require payment `order_id`, then call `applyFailedPayment` (marks an uncaptured payment failed; the order row is not changed, writes `PAYMENT_FAILED` audit when the payment changed)
 *   8. Log and ignore an unknown event name, including refund events
 *   9. Return 200 `no-store` `{ ok: true }` for a valid event; a caught error logs and returns 500 so Razorpay retries
 */
export async function POST(req: NextRequest) {
  const rawBody = await req.text();
  const signature = req.headers.get("x-razorpay-signature");

  if (!signature) {
    return noStore({ error: "Missing webhook signature" }, { status: 400 });
  }

  let valid = false;
  try {
    valid = verifyWebhookSignature(rawBody, signature);
  } catch (err) {
    console.error("[RAZORPAY WEBHOOK] Signature check failed", err);
    return noStore(
      { error: "Webhook secret is not configured" },
      { status: 500 },
    );
  }

  if (!valid) {
    return noStore({ error: "Invalid webhook signature" }, { status: 400 });
  }

  let event: WebhookEvent;
  try {
    event = JSON.parse(rawBody) as WebhookEvent;
  } catch {
    return noStore({ error: "Invalid JSON body" }, { status: 400 });
  }

  try {
    const pool = await getPool();
    const payment = event.payload?.payment?.entity;

    switch (event.event) {
      case "payment.captured":
      case "order.paid": {
        if (!payment?.id || !payment.order_id) {
          console.warn(
            `[RAZORPAY WEBHOOK] ${event.event ?? "event"} without payment entity`,
          );
          break;
        }

        /* Currency and amount must be present and valid in the event. A
           missing or malformed entity is logged and ignored; the route still
           answers 200 so Razorpay stops retrying. */
        const currency =
          typeof payment.currency === "string" ? payment.currency.trim() : "";
        const amountPaise = Number(payment.amount);
        if (
          !currency ||
          typeof payment.amount !== "number" ||
          !Number.isInteger(amountPaise) ||
          amountPaise <= 0
        ) {
          console.warn(
            `[RAZORPAY WEBHOOK] ${event.event} ignored for Razorpay order ${payment.order_id}: missing or invalid amount/currency (amount=${String(payment.amount)}, currency=${String(payment.currency)})`,
          );
          break;
        }

        const result = await applyCapturedPayment(pool, {
          gatewayOrderId: payment.order_id,
          gatewayPaymentId: payment.id,
          amountPaise,
          currency,
          method: payment.method ?? null,
          paidAt: unixSecondsToSqlDateTime(payment.created_at),
          rawResponse: payment,
          source: "webhook",
        });

        if (result.ignored) {
          console.warn(
            `[RAZORPAY WEBHOOK] ${event.event} ignored for Razorpay order ${payment.order_id}: ${result.reason ?? "state guard"}`,
          );
        } else if (!result.handled) {
          console.warn(
            `[RAZORPAY WEBHOOK] ${event.event} was not applied for Razorpay order ${payment.order_id}`,
          );
        } else if (result.duplicate) {
          console.error(
            `[RAZORPAY WEBHOOK] ${event.event} recorded a duplicate capture for already-paid order ${result.orderId ?? "unknown"} (Razorpay order ${payment.order_id}); no invoice job queued`,
          );
        } else if (
          result.orderPaymentStatus === "paid" &&
          result.orderId
        ) {
          const invoiceJob = await queueOrderInvoiceJob(pool, result.orderId);
          if (!invoiceJob.queued && invoiceJob.reason === "error") {
            throw new Error(
              `Could not queue invoice job for order ${result.orderId}`,
            );
          }
        }
        break;
      }

      case "payment.failed": {
        if (!payment?.order_id) {
          console.warn("[RAZORPAY WEBHOOK] payment.failed without payment entity");
          break;
        }

        await applyFailedPayment(pool, {
          gatewayOrderId: payment.order_id,
          gatewayPaymentId: payment.id ?? null,
          failureReason:
            payment.error_description ??
            payment.error_code ??
            "Payment failed",
          rawResponse: payment,
          source: "webhook",
        });
        break;
      }

      default:
        console.info(
          `[RAZORPAY WEBHOOK] Ignored event ${event.event ?? "unknown"}`,
        );
    }

    return noStore({ ok: true });
  } catch (err) {
    console.error("[RAZORPAY WEBHOOK]", err);
    return noStore({ error: "Webhook handling failed" }, { status: 500 });
  }
}
