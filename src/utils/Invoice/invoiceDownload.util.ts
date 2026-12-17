import type { RowDataPacket } from "mysql2/promise";

import { getPool } from "../../lib/Database/main.db";
import { ImageKitService } from "../../services/Imagekit.service";

interface InvoiceFileRow extends RowDataPacket {
  file_name: string | null;
  url: string;
  order_number: string;
}

function sanitizeFileName(value: string): string {
  const clean = value.replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "");
  return clean || "invoice";
}

/**
 * Loads the issued invoice PDF for one order from ImageKit.
 *
 * @async
 * @function buildInvoicePdfForOrder
 * @description The invoice PDF lives in ImageKit and is recorded in
 *              `imagekit_files` as `entity_type = 'order'`,
 *              `file_purpose = 'order_invoice_pdf'`, `entity_id = orderId`.
 *              When `userId` is passed, the invoice is returned only if the
 *              order belongs to that user, so a shopper cannot download another
 *              shopper's invoice by changing the order id.
 *
 * @param {string} orderId - The order id
 * @param {Object} [options] - Access scope
 * @param {string} [options.userId] - Restrict to this owner's order
 *
 * @returns {Promise<{ pdf: Buffer; fileName: string; orderNumber: string } | null>}
 *          The stored PDF bytes and download name, or `null` when no invoice exists
 */
export async function buildInvoicePdfForOrder(
  orderId: string,
  options: { userId?: string } = {},
): Promise<{ pdf: Buffer; fileName: string; orderNumber: string } | null> {
  const pool = await getPool();
  const params: unknown[] = [orderId];
  let ownerFilter = "";

  if (options.userId) {
    ownerFilter = " AND o.user_id = ?";
    params.push(options.userId);
  }

  const [rows] = await pool.query<InvoiceFileRow[]>(
    `SELECT f.file_name,
            f.url,
            o.order_number
       FROM imagekit_files f
       JOIN orders o ON o.id = f.entity_id
      WHERE f.entity_type = 'order'
        AND f.file_purpose = 'order_invoice_pdf'
        AND f.entity_id = ?${ownerFilter}
      ORDER BY f.created_at DESC, f.id DESC
      LIMIT 1`,
    params,
  );

  const row = rows[0];
  if (!row) return null;

  const pdf = await ImageKitService.getFileAsBuffer(row.url);

  return {
    pdf,
    fileName: sanitizeFileName(
      row.file_name ?? `invoice-${row.order_number}.pdf`,
    ),
    orderNumber: row.order_number,
  };
}
