import { NextRequest } from "next/server";

import { getPool } from "../../../../../lib/Database/main.db";
import { noStore } from "../../../../../utils/Api/apiResponse.util";
import {
  applyCapturedPayment,
  applyFailedPayment,
  applyRefundProcessed,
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

type WebhookRefund = {
  id?: string;
  payment_id?: string | null;
  amount?: number;
  currency?: string;
  created_at?: number;
};

type WebhookEvent = {
  event?: string;
  payload?: {
    payment?: { entity?: WebhookPayment };
    order?: { entity?: { id?: string; amount_paid?: number } };
    refund?: { entity?: WebhookRefund };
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
 *              handles `payment.captured`, `order.paid`, `payment.failed`,
 *              `refund.processed`, `refund.created` and `refund.failed`, updating
 *              `payments` and `orders` through the shared payment-state helpers.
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
 *   5. Read `payload.payment.entity` and `payload.refund.entity`
 *   6. For `payment.captured` or `order.paid`, require payment `id` and `order_id`, then call `applyCapturedPayment` (matches the stored payment by `gateway_order_id`, checks amount and currency, marks `payments` `captured` and order `payment_status = 'paid'`, writes `PAYMENT_CAPTURED` audit when the order changed)
 *   7. For `payment.failed`, require payment `order_id`, then call `applyFailedPayment` (marks an uncaptured payment failed and a pending order failed, writes `PAYMENT_FAILED` audit when status changed)
 *   8. For `refund.processed`, require refund `payment_id`, then call `applyRefundProcessed` (marks the payment `refunded` with refund amount/time and sets order `payment_status = 'refunded'`, writes `PAYMENT_REFUNDED` audit)
 *   9. For `refund.created` and `refund.failed`, log the event and leave the database unchanged
 *   10. Log and ignore an unknown event name
 *   11. Return 200 `no-store` `{ ok: true }` for a valid event; a caught error logs and returns 500 so Razorpay retries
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
    const refund = event.payload?.refund?.entity;

    switch (event.event) {
      case "payment.captured":
      case "order.paid": {
        if (!payment?.id || !payment.order_id) {
          console.warn(
            `[RAZORPAY WEBHOOK] ${event.event ?? "event"} without payment entity`,
          );
          break;
        }

        const result = await applyCapturedPayment(pool, {
          gatewayOrderId: payment.order_id,
          gatewayPaymentId: payment.id,
          amountPaise: Number(payment.amount ?? 0),
          currency: payment.currency ?? null,
          method: payment.method ?? null,
          paidAt: unixSecondsToSqlDateTime(payment.created_at),
          rawResponse: payment,
          source: "webhook",
        });

        if (!result.handled) {
          console.warn(
            `[RAZORPAY WEBHOOK] ${event.event} was not applied for Razorpay order ${payment.order_id}`,
          );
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

      case "refund.processed": {
        if (!refund?.payment_id) {
          console.warn(
            "[RAZORPAY WEBHOOK] refund.processed without refund entity",
          );
          break;
        }

        await applyRefundProcessed(pool, {
          gatewayPaymentId: refund.payment_id,
          refundAmountPaise: Number(refund.amount ?? 0),
          refundedAt: unixSecondsToSqlDateTime(refund.created_at),
          rawResponse: refund,
        });
        break;
      }

      case "refund.failed":
      case "refund.created":
        console.info(
          `[RAZORPAY WEBHOOK] ${event.event} for payment ${refund?.payment_id ?? "unknown"}`,
        );
        break;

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
