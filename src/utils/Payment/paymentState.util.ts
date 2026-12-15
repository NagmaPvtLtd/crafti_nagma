import type { Pool, RowDataPacket } from "mysql2/promise";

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
}

interface PaymentRefundRow extends RowDataPacket {
  id: string;
  order_id: string;
  order_number: string;
  user_id: string | null;
  status: "created" | "authorized" | "captured" | "failed" | "refunded";
  order_payment_status: PaymentStatus;
}

export type ApplyCapturedInput = {
  gatewayOrderId: string;
  gatewayPaymentId: string;
  amountPaise: number;
  currency?: string | null;
  method?: string | null;
  signature?: string | null;
  paidAt?: string | null;
  rawResponse?: unknown;
  source: "verify" | "webhook";
};

export type PaymentStateResult = {
  handled: boolean;
  changed: boolean;
  orderId: string | null;
  orderPaymentStatus: PaymentStatus | null;
};

/**
 * Marks one payment captured and its order paid. Idempotent: a webhook retry
 * or a verify call after the webhook sees the same result and writes no second
 * audit row.
 */
export async function applyCapturedPayment(
  pool: Pool,
  input: ApplyCapturedInput,
): Promise<PaymentStateResult> {
  const conn = await pool.getConnection();

  try {
    await conn.beginTransaction();

    const [rows] = await conn.query<PaymentOrderRow[]>(
      `SELECT p.id, p.order_id, o.order_number, o.user_id,
              p.amount, p.currency, p.status,
              o.payment_status AS order_payment_status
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

    const expectedPaise = Math.round(Number(row.amount) * 100);
    if (
      !Number.isFinite(input.amountPaise) ||
      input.amountPaise !== expectedPaise
    ) {
      await conn.rollback();
      console.error(
        `[PAYMENT - CAPTURE] Amount mismatch for ${row.order_number}: expected ${expectedPaise} paise, got ${input.amountPaise} (${input.source})`,
      );
      return {
        handled: false,
        changed: false,
        orderId: row.order_id,
        orderPaymentStatus: row.order_payment_status,
      };
    }

    if (input.currency && input.currency !== row.currency) {
      await conn.rollback();
      console.error(
        `[PAYMENT - CAPTURE] Currency mismatch for ${row.order_number}: expected ${row.currency}, got ${input.currency} (${input.source})`,
      );
      return {
        handled: false,
        changed: false,
        orderId: row.order_id,
        orderPaymentStatus: row.order_payment_status,
      };
    }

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
        row.id,
      ],
    );

    const changed = row.order_payment_status !== "paid";

    await conn.query(
      `UPDATE orders
          SET payment_status = 'paid',
              payment_lock_until = NULL,
              updated_at = ?
        WHERE id = ?`,
      [now, row.order_id],
    );

    await conn.commit();

    if (changed) {
      try {
        await auditLog.log(pool, {
          userId: row.user_id,
          action: "PAYMENT_CAPTURED",
          entityType: "PAYMENT",
          entityId: row.id,
          description: `Payment ${input.gatewayPaymentId} captured for order ${row.order_number} (${input.source})`,
          metadata: {
            orderId: row.order_id,
            orderNumber: row.order_number,
            paymentId: row.id,
            gatewayPaymentId: input.gatewayPaymentId,
            amount: Number(row.amount),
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

export type ApplyFailedInput = {
  gatewayOrderId: string;
  gatewayPaymentId?: string | null;
  failureReason?: string | null;
  rawResponse?: unknown;
  source: "verify" | "webhook";
};

/** Marks a payment failed and the order failed only while it is still unpaid. */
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
              o.payment_status AS order_payment_status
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

    const [result] = await conn.query(
      `UPDATE orders
          SET payment_status = 'failed', updated_at = ?
        WHERE id = ? AND payment_status = 'pending'`,
      [now, row.order_id],
    );
    const changed =
      typeof result === "object" &&
      result !== null &&
      "affectedRows" in result &&
      Number((result as { affectedRows?: number }).affectedRows ?? 0) > 0;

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
      orderPaymentStatus: changed ? "failed" : row.order_payment_status,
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

export type ApplyRefundInput = {
  gatewayPaymentId: string;
  refundAmountPaise: number;
  refundedAt?: string | null;
  rawResponse?: unknown;
};

/** Marks one captured payment refunded and its order payment refunded. */
export async function applyRefundProcessed(
  pool: Pool,
  input: ApplyRefundInput,
): Promise<PaymentStateResult> {
  const conn = await pool.getConnection();

  try {
    await conn.beginTransaction();

    const [rows] = await conn.query<PaymentRefundRow[]>(
      `SELECT p.id, p.order_id, o.order_number, o.user_id, p.status,
              o.payment_status AS order_payment_status
         FROM payments p
         JOIN orders o ON o.id = p.order_id
        WHERE p.gateway_payment_id = ?
        ORDER BY p.created_at DESC, p.id DESC
        LIMIT 1
        FOR UPDATE`,
      [input.gatewayPaymentId],
    );

    const row = rows[0];
    if (!row) {
      await conn.rollback();
      console.error(
        `[PAYMENT - REFUND] No payment row for Razorpay payment ${input.gatewayPaymentId}`,
      );
      return {
        handled: false,
        changed: false,
        orderId: null,
        orderPaymentStatus: null,
      };
    }

    const now = getCurrentDateTime();
    const refundedAt = input.refundedAt ?? now;
    const refundAmount = Number((input.refundAmountPaise / 100).toFixed(2));
    const rawJson =
      input.rawResponse === undefined
        ? null
        : JSON.stringify(input.rawResponse);
    const previousStatus = row.status;

    await conn.query(
      `UPDATE payments
          SET status = 'refunded',
              refunded_at = COALESCE(refunded_at, ?),
              refund_amount = ?,
              raw_response = COALESCE(?, raw_response),
              updated_at = ?
        WHERE id = ?`,
      [refundedAt, refundAmount, rawJson, now, row.id],
    );

    const [result] = await conn.query(
      `UPDATE orders
          SET payment_status = 'refunded', updated_at = ?
        WHERE id = ? AND payment_status <> 'refunded'`,
      [now, row.order_id],
    );
    const changed =
      typeof result === "object" &&
      result !== null &&
      "affectedRows" in result &&
      Number((result as { affectedRows?: number }).affectedRows ?? 0) > 0;

    await conn.commit();

    if (previousStatus !== "refunded" || changed) {
      try {
        await auditLog.log(pool, {
          userId: row.user_id,
          action: "PAYMENT_REFUNDED",
          entityType: "PAYMENT",
          entityId: row.id,
          description: `Refund of ${refundAmount} processed for order ${row.order_number}`,
          metadata: {
            orderId: row.order_id,
            orderNumber: row.order_number,
            paymentId: row.id,
            gatewayPaymentId: input.gatewayPaymentId,
            refundAmount,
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
      orderPaymentStatus: changed ? "refunded" : row.order_payment_status,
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
