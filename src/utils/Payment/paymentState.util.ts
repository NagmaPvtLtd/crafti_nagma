import type { Pool, PoolConnection, RowDataPacket } from "mysql2/promise";

import { auditLog } from "../../services/AuditLog.service";
import type { PaymentStatus } from "../../types/Order/Order.types";
import { getCurrentDateTime } from "../ValueFetcher/getDateTime.util";

interface PaymentOrderRow extends RowDataPacket {
  id: string;
  order_id: string;
  order_number: string;
  user_id: string | null;
  amount: number | string;
  currency: string;
  status: "created" | "authorized" | "captured" | "failed" | "refunded";
  order_payment_status: PaymentStatus;
  order_status: string;
  order_refunded: boolean | number;
}

interface OrderLookupRow extends RowDataPacket {
  order_id: string;
}

interface OrderLockRow extends RowDataPacket {
  id: string;
  order_number: string;
  user_id: string | null;
  payment_status: PaymentStatus;
  order_status: string;
  order_refunded: boolean | number;
}

interface CapturedPaymentRow extends RowDataPacket {
  id: string;
  order_id: string;
  amount: number | string;
  currency: string;
  status: "created" | "authorized" | "captured" | "failed" | "refunded";
  created_at: string;
}

interface SiblingPaymentRow extends RowDataPacket {
  id: string;
  gateway_order_id: string | null;
  gateway_payment_id: string | null;
  status: string;
  amount: number | string;
  created_at: string;
}

export type ApplyCapturedInput = {
  gatewayOrderId: string;
  gatewayPaymentId: string;
  amountPaise: number;
  /** Required: missing, empty or mismatched currency is rejected. */
  currency: string;
  method?: string | null;
  signature?: string | null;
  paidAt?: string | null;
  rawResponse?: unknown;
  source: "verify" | "webhook";
};

export type PaymentStateResult = {
  handled: boolean;
  changed: boolean;
  /** True when a state guard deliberately skipped the event. */
  ignored?: boolean;
  /** Why the event was ignored: a refunded payment or a non-payable order. */
  reason?: "refunded" | "order_not_payable";
  /** True when this capture is a second payment for an already-paid order. */
  duplicate?: boolean;
  /** Local payment id of the original captured payment, when known. */
  existingPaymentId?: string | null;
  orderId: string | null;
  orderPaymentStatus: PaymentStatus | null;
};

/**
 * Marks one payment captured and its order paid. Idempotent: a webhook retry
 * or a verify call after the webhook sees the same result and writes no second
 * audit row.
 *
 * Locks the order row first, then the matched payment row (same lock order as
 * the pay, cancel and cancel-payment routes).
 *
 * State guards: a refunded payment/order is never revived, and an unpaid
 * order is only marked paid while `order_status = 'accepted'`. A refunded
 * payment or a non-accepted unpaid order returns `ignored: true` with no
 * writes and no audit row. Amount must match the stored amount in paise, and
 * currency is required: a missing, empty or mismatched currency is rejected
 * (`handled: false`, no writes).
 *
 * An already-paid order stays idempotent at any order status (including a
 * rejected order waiting for its manual refund): a repeated capture for the
 * same already-captured payment changes nothing and writes no second audit
 * row. A capture for a DIFFERENT payment row of that order is a duplicate:
 * the row is stored as `captured` with its gateway ids and raw response, the
 * order row is left alone, no second invoice is queued by the callers, and
 * one structured error log + one `PAYMENT_DUPLICATE_CAPTURED` audit row are
 * written for manual refund. The result carries `duplicate: true` and
 * `existingPaymentId`.
 */
export async function applyCapturedPayment(
  pool: Pool,
  input: ApplyCapturedInput,
): Promise<PaymentStateResult> {
  const conn = await pool.getConnection();

  try {
    await conn.beginTransaction();

    const [lookupRows] = await conn.query<OrderLookupRow[]>(
      `SELECT order_id
         FROM payments
        WHERE gateway_order_id = ?
        ORDER BY created_at DESC, id DESC
        LIMIT 1`,
      [input.gatewayOrderId],
    );

    const orderId = lookupRows[0]?.order_id;
    if (!orderId) {
      await conn.rollback();
      console.error(
        `[PAYMENT - CAPTURE] No payment row for Razorpay order ${input.gatewayOrderId} (${input.source})`,
      );
      return {
        handled: false,
        changed: false,
        orderId: null,
        orderPaymentStatus: null,
      };
    }

    /* Lock the order row first, then the payment row. */
    const [orderRows] = await conn.query<OrderLockRow[]>(
      `SELECT id, order_number, user_id, payment_status, order_status,
              order_refunded
         FROM orders
        WHERE id = ?
        LIMIT 1
        FOR UPDATE`,
      [orderId],
    );
    const orderRow = orderRows[0];

    if (!orderRow) {
      await conn.rollback();
      console.error(
        `[PAYMENT - CAPTURE] No order row ${orderId} for Razorpay order ${input.gatewayOrderId} (${input.source})`,
      );
      return {
        handled: false,
        changed: false,
        orderId: null,
        orderPaymentStatus: null,
      };
    }

    const [paymentRows] = await conn.query<CapturedPaymentRow[]>(
      `SELECT id, order_id, amount, currency, status,
              DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') AS created_at
         FROM payments
        WHERE order_id = ? AND gateway_order_id = ?
        ORDER BY created_at DESC, id DESC
        LIMIT 1
        FOR UPDATE`,
      [orderRow.id, input.gatewayOrderId],
    );
    const payment = paymentRows[0];

    if (!payment) {
      await conn.rollback();
      console.error(
        `[PAYMENT - CAPTURE] No payment row for Razorpay order ${input.gatewayOrderId} (${input.source})`,
      );
      return {
        handled: false,
        changed: false,
        orderId: orderRow.id,
        orderPaymentStatus: orderRow.payment_status,
      };
    }

    /* A refunded payment or order must never be revived by a late capture. */
    if (
      payment.status === "refunded" ||
      orderRow.payment_status === "refunded"
    ) {
      await conn.rollback();
      console.warn(
        `[PAYMENT - CAPTURE] Ignored refunded order ${orderRow.order_number}: payment is ${payment.status}, order payment_status is ${orderRow.payment_status}, gatewayOrderId=${input.gatewayOrderId}, gatewayPaymentId=${input.gatewayPaymentId} (${input.source})`,
      );
      return {
        handled: true,
        changed: false,
        ignored: true,
        reason: "refunded",
        orderId: orderRow.id,
        orderPaymentStatus: orderRow.payment_status,
      };
    }

    /* An unpaid order can only be paid while it is `accepted`. Cancelled,
       rejected, pending and other non-accepted orders are never marked paid
       by a late capture. An already-paid order stays idempotent (for example
       a rejected order waiting for its manual refund keeps payment_status
       = 'paid'). */
    if (
      orderRow.payment_status !== "paid" &&
      orderRow.order_status !== "accepted"
    ) {
      await conn.rollback();
      console.warn(
        `[PAYMENT - CAPTURE] Blocked capture for order ${orderRow.order_number}: order_status=${orderRow.order_status}, payment_status=${orderRow.payment_status}, order_refunded=${orderRow.order_refunded ? 1 : 0}, gatewayOrderId=${input.gatewayOrderId}, gatewayPaymentId=${input.gatewayPaymentId} (${input.source})`,
      );
      return {
        handled: true,
        changed: false,
        ignored: true,
        reason: "order_not_payable",
        orderId: orderRow.id,
        orderPaymentStatus: orderRow.payment_status,
      };
    }

    const expectedPaise = Math.round(Number(payment.amount) * 100);
    if (
      !Number.isFinite(input.amountPaise) ||
      input.amountPaise !== expectedPaise
    ) {
      await conn.rollback();
      console.error(
        `[PAYMENT - CAPTURE] Amount mismatch for ${orderRow.order_number}: expected ${expectedPaise} paise, got ${input.amountPaise} (${input.source})`,
      );
      return {
        handled: false,
        changed: false,
        orderId: orderRow.id,
        orderPaymentStatus: orderRow.payment_status,
      };
    }

    /* Currency is required and must match the stored value exactly. */
    const expectedCurrency = payment.currency?.trim() ?? "";
    const receivedCurrency = input.currency?.trim() ?? "";
    if (!expectedCurrency || !receivedCurrency) {
      await conn.rollback();
      console.error(
        `[PAYMENT - CAPTURE] Currency ${receivedCurrency ? "missing on stored payment" : "missing"} for ${orderRow.order_number}: expected "${expectedCurrency}", got "${receivedCurrency}" (${input.source})`,
      );
      return {
        handled: false,
        changed: false,
        orderId: orderRow.id,
        orderPaymentStatus: orderRow.payment_status,
      };
    }
    if (receivedCurrency !== expectedCurrency) {
      await conn.rollback();
      console.error(
        `[PAYMENT - CAPTURE] Currency mismatch for ${orderRow.order_number}: expected ${expectedCurrency}, got ${receivedCurrency} (${input.source})`,
      );
      return {
        handled: false,
        changed: false,
        orderId: orderRow.id,
        orderPaymentStatus: orderRow.payment_status,
      };
    }

    /* Another payment row of this order that is already captured/refunded
       means this capture is an extra (duplicate) payment. */
    const [siblingRows] = await conn.query<SiblingPaymentRow[]>(
      `SELECT id, gateway_order_id, gateway_payment_id, status, amount,
              DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') AS created_at
         FROM payments
        WHERE order_id = ? AND id <> ? AND status IN ('captured', 'refunded')
        ORDER BY created_at ASC, id ASC
        LIMIT 1
        FOR UPDATE`,
      [orderRow.id, payment.id],
    );
    const sibling = siblingRows[0];

    /* A retried event for the original captured payment is a normal
       idempotent repeat, not a duplicate. */
    const matchedBeforeSibling =
      sibling !== undefined &&
      (payment.created_at < sibling.created_at ||
        (payment.created_at === sibling.created_at &&
          payment.id < sibling.id));

    const duplicate =
      sibling !== undefined
        ? !(payment.status === "captured" && matchedBeforeSibling)
        : payment.status !== "captured" &&
          orderRow.payment_status === "paid";

    const wasAlreadyRecorded = payment.status === "captured";
    const now = getCurrentDateTime();
    const paidAt = input.paidAt ?? now;
    const rawJson =
      input.rawResponse === undefined
        ? null
        : JSON.stringify(input.rawResponse);

    await conn.query(
      `UPDATE payments
          SET status = 'captured',
              gateway_payment_id = COALESCE(?, gateway_payment_id),
              gateway_signature = COALESCE(?, gateway_signature),
              method = COALESCE(?, method),
              raw_response = COALESCE(?, raw_response),
              failure_reason = NULL,
              paid_at = COALESCE(paid_at, ?),
              updated_at = ?
        WHERE id = ?`,
      [
        input.gatewayPaymentId,
        input.signature ?? null,
        input.method ?? null,
        rawJson,
        paidAt,
        now,
        payment.id,
      ],
    );

    if (duplicate) {
      await conn.commit();

      if (!wasAlreadyRecorded) {
        console.error(
          `[PAYMENT - DUPLICATE CAPTURE] Second captured payment for already-paid order ${orderRow.order_number}`,
          {
            orderId: orderRow.id,
            orderNumber: orderRow.order_number,
            paymentId: payment.id,
            gatewayOrderId: input.gatewayOrderId,
            gatewayPaymentId: input.gatewayPaymentId,
            amount: Number(payment.amount),
            existingPaymentId: sibling?.id ?? null,
            existingGatewayOrderId: sibling?.gateway_order_id ?? null,
            existingGatewayPaymentId: sibling?.gateway_payment_id ?? null,
            source: input.source,
          },
        );

        try {
          await auditLog.log(pool, {
            userId: orderRow.user_id,
            action: "PAYMENT_DUPLICATE_CAPTURED",
            entityType: "PAYMENT",
            entityId: payment.id,
            description: `Duplicate payment ${input.gatewayPaymentId} captured for already-paid order ${orderRow.order_number} (${input.source})`,
            metadata: {
              orderId: orderRow.id,
              orderNumber: orderRow.order_number,
              paymentId: payment.id,
              gatewayOrderId: input.gatewayOrderId,
              gatewayPaymentId: input.gatewayPaymentId,
              amount: Number(payment.amount),
              existingPaymentId: sibling?.id ?? null,
              existingGatewayOrderId: sibling?.gateway_order_id ?? null,
              existingGatewayPaymentId: sibling?.gateway_payment_id ?? null,
              duplicate: true,
              source: input.source,
            },
          });
        } catch {
          /* audit must never break the response */
        }
      }

      return {
        handled: true,
        changed: false,
        duplicate: true,
        existingPaymentId: sibling?.id ?? null,
        orderId: orderRow.id,
        orderPaymentStatus: orderRow.payment_status,
      };
    }

    const changed = orderRow.payment_status !== "paid";

    await conn.query(
      `UPDATE orders
          SET payment_status = 'paid',
              payment_lock_until = NULL,
              updated_at = ?
        WHERE id = ?`,
      [now, orderRow.id],
    );

    await conn.commit();

    if (changed) {
      try {
        await auditLog.log(pool, {
          userId: orderRow.user_id,
          action: "PAYMENT_CAPTURED",
          entityType: "PAYMENT",
          entityId: payment.id,
          description: `Payment ${input.gatewayPaymentId} captured for order ${orderRow.order_number} (${input.source})`,
          metadata: {
            orderId: orderRow.id,
            orderNumber: orderRow.order_number,
            paymentId: payment.id,
            gatewayPaymentId: input.gatewayPaymentId,
            amount: Number(payment.amount),
            source: input.source,
          },
        });
      } catch {
        /* audit must never break the response */
      }
    }

    return {
      handled: true,
      changed,
      duplicate: false,
      orderId: orderRow.id,
      orderPaymentStatus: "paid",
    };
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
}

/**
 * Marks every active (`created`/`authorized`) Razorpay payment row of an order
 * as `failed` with the given reason. Runs on the caller's transaction
 * connection while the caller holds the order row lock. Captured and refunded
 * rows are never touched, so a paid order waiting for its manual refund keeps
 * its captured payment. Returns the number of rows changed.
 */
export async function voidActivePayments(
  conn: PoolConnection,
  orderId: string,
  reason: string,
  now: string,
): Promise<number> {
  const [result] = await conn.query(
    `UPDATE payments
        SET status = 'failed',
            failure_reason = ?,
            updated_at = ?
      WHERE order_id = ?
        AND gateway = 'razorpay'
        AND status IN ('created', 'authorized')`,
    [reason.slice(0, 500), now, orderId],
  );

  return typeof result === "object" &&
    result !== null &&
    "affectedRows" in result
    ? Number((result as { affectedRows?: number }).affectedRows ?? 0)
    : 0;
}

export type ApplyFailedInput = {
  gatewayOrderId: string;
  gatewayPaymentId?: string | null;
  failureReason?: string | null;
  rawResponse?: unknown;
  source: "verify" | "webhook";
};

/**
 * Marks a payment failed (status, gateway payment id, reason, raw response)
 * and writes one `PAYMENT_FAILED` audit row when the payment row changed.
 *
 * The order row is never touched: a failed payment does not reset
 * `orders.payment_status`, so a closed order is never reopened. An open order
 * with `payment_status = 'failed'` can still retry because `pay` resets it
 * to `pending` in Phase B. A captured or refunded payment row is never
 * downgraded and returns `handled: true, changed: false`.
 */
export async function applyFailedPayment(
  pool: Pool,
  input: ApplyFailedInput,
): Promise<PaymentStateResult> {
  const conn = await pool.getConnection();

  try {
    await conn.beginTransaction();

    const [rows] = await conn.query<PaymentOrderRow[]>(
      `SELECT p.id, p.order_id, o.order_number, o.user_id,
              p.amount, p.currency, p.status,
              o.payment_status AS order_payment_status,
              o.order_status, o.order_refunded
         FROM payments p
         JOIN orders o ON o.id = p.order_id
        WHERE p.gateway_order_id = ?
        ORDER BY p.created_at DESC, p.id DESC
        LIMIT 1
        FOR UPDATE`,
      [input.gatewayOrderId],
    );

    const row = rows[0];
    if (!row) {
      await conn.rollback();
      return {
        handled: false,
        changed: false,
        orderId: null,
        orderPaymentStatus: null,
      };
    }

    /* A late failure event must never downgrade a captured payment. */
    if (row.status === "captured" || row.status === "refunded") {
      await conn.rollback();
      return {
        handled: true,
        changed: false,
        orderId: row.order_id,
        orderPaymentStatus: row.order_payment_status,
      };
    }

    const now = getCurrentDateTime();
    const reason = input.failureReason?.trim() || "Payment failed";
    const rawJson =
      input.rawResponse === undefined
        ? null
        : JSON.stringify(input.rawResponse);
    const previousStatus = row.status;

    await conn.query(
      `UPDATE payments
          SET status = 'failed',
              gateway_payment_id = COALESCE(?, gateway_payment_id),
              failure_reason = ?,
              raw_response = COALESCE(?, raw_response),
              updated_at = ?
        WHERE id = ?`,
      [input.gatewayPaymentId ?? null, reason.slice(0, 500), rawJson, now, row.id],
    );

    /* A failed payment never changes the order row (admin decision). Only
       the payment row and its audit record change; the order keeps its
       current status and payment_status. */
    const changed = previousStatus !== "failed";

    await conn.commit();

    if (previousStatus !== "failed") {
      try {
        await auditLog.log(pool, {
          userId: row.user_id,
          action: "PAYMENT_FAILED",
          entityType: "PAYMENT",
          entityId: row.id,
          description: `Payment failed for order ${row.order_number}: ${reason}`,
          metadata: {
            orderId: row.order_id,
            orderNumber: row.order_number,
            paymentId: row.id,
            reason,
            source: input.source,
          },
        });
      } catch {
        /* audit must never break the response */
      }
    }

    return {
      handled: true,
      changed,
      orderId: row.order_id,
      orderPaymentStatus: row.order_payment_status,
    };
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
}
