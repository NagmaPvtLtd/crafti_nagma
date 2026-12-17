import { NextRequest } from "next/server";

import { apiError } from "../../../../../../utils/Api/apiResponse.util";
import { requireManager } from "../../../../../../utils/Auth/Auth.requireRole.util";
import { buildInvoicePdfForOrder } from "../../../../../../utils/Invoice/invoiceDownload.util";

/**
 * Downloads any order's invoice as a PDF for staff.
 *
 * @async
 * @function GET
 * @description Manager-and-above endpoint used by the manager orders page and
 *              the admin payments page. It loads the issued invoice for the
 *              order, fetches the stored ImageKit page images, converts them to
 *              a PDF on demand and streams it as an attachment. The PDF is
 *              never stored.
 *
 * @param {NextRequest} req - The incoming HTTP request
 * @param {Object} context - Next.js route context
 * @param {Promise<{ orderId: string }>} context.params - Route parameters
 *              (`(await context.params).orderId`, trimmed to 10-40 characters)
 *
 * @returns {Promise<Response>} `application/pdf` attachment on success
 *
 * @throws {400} `INVALID_INPUT` - `orderId` is shorter than 10 or longer than 40 characters
 * @throws {401} Unauthorized - no active session or no session user id
 * @throws {403} Forbidden - role below manager or inactive account
 * @throws {404} `NOT_FOUND` - no issued invoice exists for this order
 * @throws {500} `SERVER_ERROR` - database, ImageKit or PDF conversion failure
 *
 * @description Workflow:
 *   1. Require a manager (or higher) with `requireManager()`
 *   2. Trim `orderId` and reject when its length is outside 10-40 characters
 *   3. Call `buildInvoicePdfForOrder(orderId)` without an owner filter
 *   4. Answer 404 `NOT_FOUND` when the order has no issued invoice
 *   5. Return the PDF with `Content-Disposition: attachment` and `no-store`
 *   6. Answer 500 `SERVER_ERROR` on database, ImageKit or PDF failures
 */
export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ orderId: string }> },
) {
  const guard = await requireManager({
    label: "GET /api/manager/orders/[orderId]/invoice",
  });
  if (!guard.ok) return guard.response;

  const { orderId: rawOrderId } = await context.params;
  const orderId = rawOrderId.trim();

  if (orderId.length < 10 || orderId.length > 40) {
    return apiError(400, "INVALID_INPUT", "A valid order id is required");
  }

  try {
    const result = await buildInvoicePdfForOrder(orderId);
    if (!result) {
      return apiError(404, "NOT_FOUND", "No invoice is available for this order");
    }

    const headers = new Headers();
    headers.set("Content-Type", "application/pdf");
    headers.set(
      "Content-Disposition",
      `attachment; filename="${result.fileName}"`,
    );
    headers.set("Cache-Control", "no-store");

    const body = new Blob([new Uint8Array(result.pdf)], {
      type: "application/pdf",
    });
    return new Response(body, { status: 200, headers });
  } catch (err) {
    console.error("[MANAGER ORDER INVOICE - GET]", err);
    return apiError(500, "SERVER_ERROR", "Could not download the invoice");
  }
}
