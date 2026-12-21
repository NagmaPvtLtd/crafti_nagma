import { NextRequest } from "next/server";

import { apiError } from "../../../../../../utils/Api/apiResponse.util";
import { requireAuth } from "../../../../../../utils/Auth/Auth.requireRole.util";
import { buildInvoicePdfForOrder } from "../../../../../../utils/Invoice/invoiceDownload.util";

/**
 * Downloads the signed-in shopper's own invoice as a PDF.
 *
 * @async
 * @function GET
 * @description Looks up the issued invoice for the order owned by the
 *              session user, fetches its stored ImageKit page images, converts
 *              them into a PDF on demand and streams it as an attachment. The
 *              PDF is never stored; the database keeps only the immutable
 *              snapshot and image references.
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
 * @throws {404} `NOT_FOUND` - no issued invoice for this order belongs to this shopper
 * @throws {500} `SERVER_ERROR` - database, ImageKit or PDF conversion failure
 *
 * @description Workflow:
 *   1. Require an active session with `requireAuth()` and read the trusted user id
 *   2. Trim `orderId` and reject when its length is outside 10-40 characters
 *   3. Call `buildInvoicePdfForOrder(orderId, { userId })` to load the owned invoice, fetch its page images and build the PDF
 *   4. Answer 404 `NOT_FOUND` when the shopper has no issued invoice for this order
 *   5. Return the PDF with `Content-Disposition: attachment` and `no-store`
 *   6. Answer 500 `SERVER_ERROR` on database, ImageKit or PDF failures
 */
export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ orderId: string }> },
) {
  const guard = await requireAuth({
    label: "GET /api/user/orders/[orderId]/invoice",
  });
  if (!guard.ok) return guard.response;

  const userId = guard.session.user.id;
  if (!userId) {
    return apiError(401, "UNAUTHORIZED", "Sign in to download the invoice");
  }

  const { orderId: rawOrderId } = await context.params;
  const orderId = rawOrderId.trim();

  if (orderId.length < 10 || orderId.length > 40) {
    return apiError(400, "INVALID_INPUT", "A valid order id is required");
  }

  try {
    const result = await buildInvoicePdfForOrder(orderId, { userId });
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
    console.error("[USER ORDER INVOICE - GET]", err);
    return apiError(500, "SERVER_ERROR", "Could not download the invoice");
  }
}
