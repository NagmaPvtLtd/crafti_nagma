import type { Pool, RowDataPacket } from "mysql2/promise";

import JobQueueCheckJobs from "../../lib/JobQueue/JobQueue.checkJobs";
import { CREATE_USER_ORDER_INVOICE } from "../../lib/JobQueue/Jobs.util";
import { ImageKitService } from "../../services/Imagekit.service";
import { queueOrderInvoiceJob } from "./invoiceQueue.util";

interface InvoiceFileRow extends RowDataPacket {
  id: string;
  file_id: string | null;
}

interface ExistingInvoiceRow extends RowDataPacket {
  id: string;
}

/**
 * Deletes any stored invoice for one order and generates it again.
 *
 * @async
 * @function regenerateOrderInvoice
 * @description Finds every `order_invoice_pdf` row for the order, removes its
 *              ImageKit file (an already-missing file counts as deleted), then
 *              removes the database rows and any pending/processing invoice
 *              jobs for the order. It queues a fresh invoice job with a new
 *              snapshot and runs one `JobQueueCheckJobs()` pass so the new PDF
 *              starts immediately. When no invoice is found, deletion is
 *              skipped and a fresh invoice is still generated.
 *
 * @param {Pool} pool - The database pool
 * @param {string} orderId - The paid order id
 * @param {string | null} userId - The manager requesting the refresh, for audit
 *
 * @returns {Promise<{ invoiceReady: boolean }>} Whether the new invoice row
 *          exists after the worker pass
 *
 * @throws {Error} When ImageKit refuses deletion or the new job cannot be queued
 */
export async function regenerateOrderInvoice(
  pool: Pool,
  orderId: string,
  userId: string | null,
): Promise<{ invoiceReady: boolean }> {
  const [invoiceRows] = await pool.query<InvoiceFileRow[]>(
    `SELECT id, file_id
       FROM imagekit_files
      WHERE entity_type = 'order'
        AND file_purpose = 'order_invoice_pdf'
        AND entity_id = ?`,
    [orderId],
  );

  for (const row of invoiceRows) {
    if (!row.file_id) continue;

    const deleted = await ImageKitService.deleteFileStrict(row.file_id, {
      userId,
      entityType: "ORDER",
      entityId: orderId,
      metadata: {
        orderId,
        imagekitFileRowId: row.id,
        filePurpose: "order_invoice_pdf",
        reason: "invoice_refresh",
      },
    });

    if (!deleted) {
      throw new Error(
        `Could not delete the stored invoice file for order ${orderId}`,
      );
    }
  }

  await pool.query(
    `DELETE FROM imagekit_files
      WHERE entity_type = 'order'
        AND file_purpose = 'order_invoice_pdf'
        AND entity_id = ?`,
    [orderId],
  );

  await pool.query(
    `DELETE FROM job_queue
      WHERE job_type = ?
        AND status IN ('pending', 'processing')
        AND JSON_UNQUOTE(JSON_EXTRACT(payload, '$.orderId')) = ?`,
    [CREATE_USER_ORDER_INVOICE, orderId],
  );

  const queued = await queueOrderInvoiceJob(pool, orderId);
  if (!queued.queued) {
    throw new Error(`Could not queue a fresh invoice job for order ${orderId}`);
  }

  for (let attempt = 0; attempt < 5; attempt += 1) {
    await JobQueueCheckJobs();

    const [readyRows] = await pool.query<ExistingInvoiceRow[]>(
      `SELECT id
         FROM imagekit_files
        WHERE entity_type = 'order'
          AND file_purpose = 'order_invoice_pdf'
          AND entity_id = ?
        LIMIT 1`,
      [orderId],
    );

    if (readyRows[0]) {
      return { invoiceReady: true };
    }
  }

  return { invoiceReady: false };
}
