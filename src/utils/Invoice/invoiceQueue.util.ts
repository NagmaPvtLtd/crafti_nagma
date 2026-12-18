import type { Pool, RowDataPacket } from "mysql2/promise";

import { insertJob } from "../../lib/JobQueue/JobInsert.util";
import { CREATE_USER_ORDER_INVOICE } from "../../lib/JobQueue/Jobs.util";
import { buildOrderInvoiceSnapshot } from "./invoiceSnapshot.util";

interface ExistingRow extends RowDataPacket {
  id: string;
}

export type QueueOrderInvoiceResult = {
  queued: boolean;
  jobId?: string;
  /** Why nothing was queued; `error` means preparation/insert failed. */
  reason?: "invoice_exists" | "job_exists" | "error";
};

/**
 * Ensures one paid order has an invoice job waiting in `job_queue`.
 *
 * @async
 * @function queueOrderInvoiceJob
 * @description Idempotent across both payment confirmations (browser verify
 *              and Razorpay webhook). It skips when the order already has an
 *              invoice row in `imagekit_files` or when a `pending`/`processing`
 *              invoice job already exists for this order, then freezes the
 *              invoice snapshot and inserts the job. Failures are logged and
 *              returned as `{ queued: false }` so they never fail a verified
 *              payment.
 *
 * @param {Pool} pool - The database pool
 * @param {string} orderId - The paid order id
 *
 * @returns {Promise<QueueOrderInvoiceResult>} `{ queued, jobId? }`
 */
export async function queueOrderInvoiceJob(
  pool: Pool,
  orderId: string,
): Promise<QueueOrderInvoiceResult> {
  try {
    const [invoiceRows] = await pool.query<ExistingRow[]>(
      `SELECT id
         FROM imagekit_files
        WHERE entity_type = 'order'
          AND entity_id = ?
          AND file_purpose = 'order_invoice_pdf'
        LIMIT 1`,
      [orderId],
    );
    if (invoiceRows[0]) {
      return { queued: false, reason: "invoice_exists" };
    }

    const [jobRows] = await pool.query<ExistingRow[]>(
      `SELECT id
         FROM job_queue
        WHERE job_type = ?
          AND status IN ('pending', 'processing')
          AND JSON_UNQUOTE(JSON_EXTRACT(payload, '$.orderId')) = ?
        LIMIT 1`,
      [CREATE_USER_ORDER_INVOICE, orderId],
    );
    if (jobRows[0]) {
      return { queued: false, reason: "job_exists" };
    }

    const invoiceSnapshot = await buildOrderInvoiceSnapshot(pool, orderId);
    const inserted = await insertJob(
      CREATE_USER_ORDER_INVOICE,
      invoiceSnapshot as unknown as Record<string, unknown>,
    );

    if (!inserted.success) {
      console.error(
        `[INVOICE JOB] Could not queue invoice job for order #${orderId}`,
        inserted.error,
      );
      return { queued: false, reason: "error" };
    }

    return { queued: true, jobId: inserted.jobId };
  } catch (err: unknown) {
    console.error(
      `[INVOICE JOB] Could not prepare invoice job for order #${orderId}`,
      err,
    );
    return { queued: false, reason: "error" };
  }
}
