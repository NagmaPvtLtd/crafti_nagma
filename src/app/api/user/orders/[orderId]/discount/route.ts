import { NextRequest } from "next/server";

import { getPool } from "../../../../../../lib/Database/main.db";
import {
  apiError,
  invalidInput,
  noStore,
} from "../../../../../../utils/Api/apiResponse.util";
import { requireAuth } from "../../../../../../utils/Auth/Auth.requireRole.util";
import { removeDiscountFromOrder } from "../../../../../../utils/Discount/discountRedemption.util";
import { getCurrentDateTime } from "../../../../../../utils/ValueFetcher/getDateTime.util";
import { orderDiscountParamsSchema } from "../../../../../../utils/zod/discount/discount.zod";

/**
 * Removes the coupon from the signed-in shopper's pending unpaid order.
 *
 * @async
 * @function DELETE
 * @description Locks the shopper's order and removes its coupon only while the order is
 *              unpaid and in `pending` status; a paid or refunded order answers 409
 *              `ORDER_ALREADY_PAID` and any other status answers 409 `ORDER_NOT_EDITABLE`.
 *              The reserved redemption is moved to `released` with the reason "Coupon
 *              removed by shopper" and the order totals are recalculated without a
 *              coupon inside the same transaction.
 *
 * @param {NextRequest} _req - Unused
 * @param {Object} context - Next.js route context
 * @param {Promise<{ orderId: string }>} context.params - Order row id (10-40 chars)
 *
 * @returns {Promise<NextResponse>} `no-store` JSON response with:
 *   - ok: always `true`
 *   - order: `id`, `itemsSubTotal`, `totalBeforeFee`, `grandTotalFeeIncluded` and the
 *     recalculated `invoice` breakdown
 *
 * @throws {400} Validation error - `orderId` is shorter than 10 or longer than 40 chars
 * @throws {401} Unauthorized - no session, inactive account, or a session without a user id
 * @throws {401} Your session is no longer active. Please sign in again. - revoked or expired session
 * @throws {404} `NOT_FOUND` - the order does not exist or belongs to another shopper
 * @throws {409} `ORDER_ALREADY_PAID` - the order is already paid or refunded
 * @throws {409} `ORDER_NOT_EDITABLE` - the order status is not `pending`
 * @throws {500} Could not remove the coupon - a database query failed
 *
 * @description Workflow:
 *   1. Initialize server and database connection
 *   2. Require a signed-in user and return the guard response when it fails
 *   3. Read the user id from the session; return 401 when it is missing
 *   4. Decode and validate `orderId` with `orderDiscountParamsSchema`
 *   5. Open a connection and begin a transaction
 *   6. Call `removeDiscountFromOrder`, which locks the order, rejects paid/refunded and
 *      non-pending orders, releases the reserved redemption, recalculates totals from the
 *      order items and updates the `orders` row
 *   7. Roll back and return the failure status, code and message when the helper fails
 *   8. Commit the transaction
 *   9. Return 200 `no-store` response with `ok` and the recalculated order summary
 *   10. Roll back and answer 500 on error, then release the connection in `finally`
 */
export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ orderId: string }> },
) {
  const guard = await requireAuth({
    label: "DELETE /api/user/orders/[orderId]/discount",
  });
  if (!guard.ok) return guard.response;

  const userId = guard.session.user.id;
  if (!userId) {
    return apiError(401, "UNAUTHORIZED", "Sign in to change this order");
  }

  const params = await context.params;
  const parsedParams = orderDiscountParamsSchema.safeParse({
    orderId: decodeURIComponent(params.orderId ?? "").trim(),
  });
  if (!parsedParams.success) {
    return invalidInput(parsedParams.error.flatten().fieldErrors);
  }
  const { orderId } = parsedParams.data;

  let conn;
  try {
    const pool = await getPool();
    conn = await pool.getConnection();
    await conn.beginTransaction();

    const result = await removeDiscountFromOrder(conn, {
      orderId,
      userId,
      now: getCurrentDateTime(),
    });
    if (!result.ok) {
      await conn.rollback();
      return apiError(result.status, result.code, result.message);
    }

    await conn.commit();
    return noStore({
      ok: true,
      order: {
        id: orderId,
        itemsSubTotal: result.itemsSubTotal,
        totalBeforeFee: result.totalBeforeFee,
        grandTotalFeeIncluded: result.grandTotalFeeIncluded,
        invoice: result.invoice,
      },
    });
  } catch (err) {
    if (conn) {
      try {
        await conn.rollback();
      } catch {
        /* the transaction may already be closed */
      }
    }
    console.error("[USER ORDER DISCOUNT - DELETE]", err);
    return apiError(500, "SERVER_ERROR", "Could not remove the coupon");
  } finally {
    conn?.release();
  }
}
