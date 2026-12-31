import { NextRequest } from "next/server";

import { getPool } from "../../../../../lib/Database/main.db";
import { setting } from "../../../../../services/Setting.service";
import { apiError, noStore } from "../../../../../utils/Api/apiResponse.util";
import { requireAuth } from "../../../../../utils/Auth/Auth.requireRole.util";
import { buildCartPayload, emptyCartPayload } from "../../../../../utils/Cart/cart.util";
import {
  applyDiscountToCart,
  removeDiscountFromCart,
} from "../../../../../utils/Discount/discountValidation.util";
import { getCurrentDateTime } from "../../../../../utils/ValueFetcher/getDateTime.util";
import { applyCouponSchema } from "../../../../../utils/zod/discount/discount.zod";

/**
 * Applies a coupon code to the signed-in shopper's active cart.
 *
 * @async
 * @function POST
 * @description Checks the `backend:discount` setting toggle, then applies or replaces the
 *              single coupon stored on the shopper's active cart through
 *              `applyDiscountToCart`. The coupon must exist, be active, be inside its
 *              time window, pass its conditions, have a real discount effect, keep the
 *              payable total at least 100 paise, and stay within its total and per-user
 *              usage limits (only `redeemed` rows count). A failed apply keeps the old
 *              coupon and returns the validation failure as 409 with a machine code. The
 *              whole cart is returned after the write.
 *
 * @param {NextRequest} req - The incoming HTTP request with a JSON body
 *
 * @body {string} code - Coupon code (trimmed, upper-cased, 2-64 chars, letters, numbers, hyphens or underscores)
 *
 * @returns {Promise<NextResponse>} `no-store` JSON response with:
 *   - ok: always `true`
 *   - items: the cart lines
 *   - summary: `itemCount`, `quantity` and `subtotal` for available lines
 *   - pricing: the paise breakdown after the coupon
 *   - discount: the applied coupon view, or `null`
 *   - discountRemoved: a removal notice, or `null`
 *
 * @throws {400} `DISCOUNT_NOT_FOUND` - the body fails `applyCouponSchema` or the code matches no coupon
 * @throws {401} Unauthorized - no active session or no session user id
 * @throws {403} `DISCOUNT_DISABLED` - the `backend:discount` toggle is OFF
 * @throws {409} The coupon failed validation; `code` is `DISCOUNT_INACTIVE`, `DISCOUNT_NOT_STARTED`, `DISCOUNT_EXPIRED`, `DISCOUNT_CONDITION_FAILED`, `DISCOUNT_NO_EFFECT`, `DISCOUNT_PAYABLE_TOO_LOW`, `DISCOUNT_USAGE_LIMIT_REACHED` or `DISCOUNT_USER_LIMIT_REACHED`
 * @throws {500} Could not apply the coupon - a database or cart query failed
 *
 * @description Workflow:
 *   1. Initialize server and database connection
 *   2. Require a signed-in user and return the guard response when it fails
 *   3. Read the user id from the session; return 401 when it is missing
 *   4. Parse the JSON body with `applyCouponSchema`; a failure returns 400 `DISCOUNT_NOT_FOUND`
 *   5. Check `setting.isBackendDiscount(pool)`; return 403 `DISCOUNT_DISABLED` when OFF
 *   6. Call `applyDiscountToCart(pool, userId, code)`, which loads the coupon, locks or
 *      creates the active cart, loads the pricing basis, validates the coupon and writes
 *      `carts.discount_id` in a transaction
 *   7. Return the failure status, code and message when the apply fails
 *   8. Build the cart payload with `buildCartPayload` (revalidates the coupon and maps
 *      items, summary, pricing, discount and discountRemoved)
 *   9. Return 200 `no-store` response with the cart payload
 *   10. Release the connection and answer 500 on database errors
 */
export async function POST(req: NextRequest) {
  const guard = await requireAuth({
    label: "POST /api/user/cart/discount",
  });
  if (!guard.ok) return guard.response;

  const userId = guard.session.user.id;
  if (!userId) {
    return apiError(401, "UNAUTHORIZED", "Sign in to apply a coupon");
  }

  const body = await req.json().catch(() => null);
  const parsed = applyCouponSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(400, "DISCOUNT_NOT_FOUND", "Enter a valid coupon code");
  }

  try {
    const pool = await getPool();
    const gate = await setting.isBackendDiscount(pool);
    if (!gate.value) {
      return apiError(403, "DISCOUNT_DISABLED", "Coupons are currently disabled");
    }

    const result = await applyDiscountToCart(pool, userId, parsed.data.code);
    if (!result.ok) {
      return apiError(result.status, result.code, result.message, {
        ...(result.details ?? {}),
        reason: result.reason,
      });
    }

    const conn = await pool.getConnection();
    try {
      const payload = await buildCartPayload(conn, {
        cartId: result.cartId,
        userId,
        now: getCurrentDateTime(),
        notice: null,
      });
      return noStore(payload);
    } finally {
      conn.release();
    }
  } catch (err) {
    console.error("[CART DISCOUNT - POST]", err);
    return apiError(500, "SERVER_ERROR", "Could not apply the coupon");
  }
}

/**
 * Removes the coupon from the signed-in shopper's active cart.
 *
 * @async
 * @function DELETE
 * @description Clears `carts.discount_id` on the shopper's active cart through
 *              `removeDiscountFromCart`. Idempotent: an account with no active cart returns
 *              the empty cart payload. The `backend:discount` toggle is not checked here,
 *              so a shopper can always remove a coupon. The whole cart is returned.
 *
 * @returns {Promise<NextResponse>} `no-store` JSON response with:
 *   - ok: always `true`
 *   - items: the cart lines
 *   - summary: `itemCount`, `quantity` and `subtotal` for available lines
 *   - pricing: the paise breakdown without a coupon
 *   - discount: always `null`
 *   - discountRemoved: always `null`
 *
 * @throws {401} Unauthorized - no active session or no session user id
 * @throws {500} Could not remove the coupon - a database or cart query failed
 *
 * @description Workflow:
 *   1. Initialize server and database connection
 *   2. Require a signed-in user and return the guard response when it fails
 *   3. Read the user id from the session; return 401 when it is missing
 *   4. Call `removeDiscountFromCart(pool, userId)`, which locks the active cart in a
 *      transaction and sets `discount_id = NULL`
 *   5. Return `emptyCartPayload()` when the shopper has no active cart
 *   6. Build the cart payload with `buildCartPayload`
 *   7. Return 200 `no-store` response with the cart payload
 *   8. Release the connection and answer 500 on database errors
 */
export async function DELETE() {
  const guard = await requireAuth({
    label: "DELETE /api/user/cart/discount",
  });
  if (!guard.ok) return guard.response;

  const userId = guard.session.user.id;
  if (!userId) {
    return apiError(401, "UNAUTHORIZED", "Sign in to remove a coupon");
  }

  try {
    const pool = await getPool();
    const result = await removeDiscountFromCart(pool, userId);
    if (!result.cartId) {
      return noStore(emptyCartPayload());
    }

    const conn = await pool.getConnection();
    try {
      const payload = await buildCartPayload(conn, {
        cartId: result.cartId,
        userId,
        now: getCurrentDateTime(),
        notice: null,
      });
      return noStore(payload);
    } finally {
      conn.release();
    }
  } catch (err) {
    console.error("[CART DISCOUNT - DELETE]", err);
    return apiError(500, "SERVER_ERROR", "Could not remove the coupon");
  }
}
