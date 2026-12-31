import { NextResponse } from "next/server";

import { getPool } from "../../../../lib/Database/main.db";
import type { CartDiscountNotice } from "../../../../types/Discount/discount.types";
import { requireAuth } from "../../../../utils/Auth/Auth.requireRole.util";
import {
  buildCartPayload,
  emptyCartPayload,
  lockCartRow,
  resolveUserCart,
} from "../../../../utils/Cart/cart.util";
import {
  loadDiscountById,
  revalidateCartDiscount,
} from "../../../../utils/Discount/discountValidation.util";
import { getCurrentDateTime } from "../../../../utils/ValueFetcher/getDateTime.util";

/* -------------------------------------------------------------------------- */
/*  GET /api/user/cart                                                        */
/* -------------------------------------------------------------------------- */

/**
 * Fetches the signed-in user's active cart, creating it on first access.
 *
 * @async
 * @function GET
 * @description Login-first cart read: there is no guest cart and no session-based
 *              cart. A visitor who is not signed in gets the empty payload with
 *              200 (not a 401), so storefront widgets that poll the cart never
 *              hit a bad request. For a signed-in user, the `status = 'active'`
 *              `carts` row is resolved from the trusted session id, created
 *              lazily when missing, and the stored coupon (if any) is revalidated
 *              in the same transaction: a coupon that is no longer valid, has
 *              reached its usage limit or sits behind an OFF `backend:discount`
 *              toggle is cleared and reported in `discountRemoved`. The payload
 *              is built with `buildCartPayload`, so the response carries the
 *              items, summary, paise pricing breakdown, applied coupon and removal
 *              notice. Totals count only active, in-stock lines.
 *
 * @returns {Promise<NextResponse>} `no-store` JSON response with:
 *   - ok: always `true`
 *   - items: every line with `variantId`, `sku`, `productName`, `productCode`,
 *            `name`, `imageUrl`, `price`, `compareAtPrice`, `quantity`,
 *            `lineTotal`, `stock`, `status`, `available` (empty for guests)
 *   - summary: `itemCount`, `quantity`, `subtotal` — available lines only
 *   - pricing: the paise breakdown after the coupon
 *   - discount: the applied coupon view, or `null`
 *   - discountRemoved: a removal notice, or `null`
 *
 * @throws {403} Forbidden - Signed in but the account is not active / has no role
 * @throws {500} Database failure while resolving or loading the cart, or auth failure
 *
 * @description Workflow:
 *   1. Authenticate the request with `requireAuth()` and read the trusted user id
 *      from `guard.session.user`; a 401 (not signed in) returns the empty
 *      payload with 200 instead of the guard response
 *   2. Initialize the database pool with `getPool()` and take a connection
 *   3. Begin a transaction and resolve the user's active cart with
 *      `resolveUserCart(conn, userId, true)`,
 *      inserting a `carts` row (`generateULID("crt")`, `status = 'active'`) when
 *      none exists; a duplicate-key race re-selects the cart it created
 *   4. Revalidate the stored coupon with `revalidateCartDiscount`; when it is
 *      missing, invalid, over its usage limit or the discount toggle is OFF, the
 *      coupon is cleared and a `notice` is returned
 *   5. Build the cart with `buildCartPayload` (lines with variant, product and
 *      one thumbnail, totals over active in-stock lines, `pricing`, `discount`
 *      and `discountRemoved`)
 *   6. Commit the transaction and return 200 `no-store` response with the payload
  *   7. Roll back and answer 500 on error, release the connection in `finally`
 */

export async function GET() {
  const guard = await requireAuth({ label: "GET /api/user/cart" });
  if (!guard.ok) {
    /* Not signed in: reads are harmless, so answer with an empty cart and 200
       instead of a 401. Other refusals (403 inactive account, 500 auth
       failure) still pass through unchanged. */
    if (guard.response.status === 401) {
      return NextResponse.json(emptyCartPayload(), {
        headers: { "Cache-Control": "no-store" },
      });
    }
    return guard.response;
  }

  const userId = guard.session.user.id;
  if (!userId) {
    console.warn("[CART - GET] ✕ session has no user id");
    return NextResponse.json(emptyCartPayload(), {
      headers: { "Cache-Control": "no-store" },
    });
  }

  const pool = await getPool();
  const conn = await pool.getConnection();

  try {
    await conn.beginTransaction();
    const now = getCurrentDateTime();
    const cartId = await resolveUserCart(conn, userId, true);
    const { notice } = cartId
      ? await revalidateCartDiscount(conn, {
          cartId,
          userId,
          now,
          mode: "cart",
        })
      : { notice: null };
    const payload = await buildCartPayload(conn, {
      cartId,
      userId,
      now,
      notice,
    });
    await conn.commit();

    return NextResponse.json(payload, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    try {
      await conn.rollback();
    } catch {
      /* the transaction may already be closed */
    }
    console.error("[CART - GET]", err);
    return NextResponse.json(
      { error: "Could not load your cart" },
      { status: 500 },
    );
  } finally {
    conn.release();
  }
}

/* -------------------------------------------------------------------------- */
/*  DELETE /api/user/cart                                                     */
/* -------------------------------------------------------------------------- */

/**
 * Empties the signed-in user's active cart.
 *
 * @async
 * @function DELETE
 * @description Deletes every `cart_items` line of the user's active cart, clears
 *              `carts.discount_id` and bumps `carts.updated_at` in one transaction
 *              with the cart row locked. When a coupon was attached, the returned
 *              empty payload carries a `discountRemoved` notice (`CART_CLEARED`)
 *              naming the coupon. The cart row itself is kept, so the next read is
 *              still the same cart. Idempotent: an account with no cart receives the
 *              empty payload instead of an error.
 *
 * @returns {Promise<NextResponse>} `no-store` JSON response with:
 *   - ok: always `true`
 *   - items: an empty array
 *   - summary: `itemCount: 0`, `quantity: 0`, `subtotal: 0`
 *   - pricing: the empty paise breakdown
 *   - discount: always `null`
 *   - discountRemoved: a `CART_CLEARED` notice when a coupon was attached, else `null`
 *
 * @throws {401} Unauthorized - No session, inactive account, or a session without a user id
 * @throws {500} Database failure while clearing the cart
 *
 * @description Workflow:
 *   1. Authenticate the request with `requireAuth()` and read the trusted user id
 *      from `guard.session.user`
 *   2. Initialize the database pool with `getPool()` and take a connection
 *   3. Resolve the active cart with `resolveUserCart(conn, userId, false)` — no cart
 *      means there is nothing to clear, so return the empty payload
 *   4. Begin a transaction and lock the cart row with `lockCartRow`
 *   5. When `carts.discount_id` is set, load the coupon and build a `CART_CLEARED`
 *      notice saying the coupon was removed because the cart is empty
 *   6. Delete every `cart_items` row of that cart and set `discount_id = NULL` with
 *      `updated_at = now` on the `carts` row
 *   7. Commit and return 200 `no-store` response with `emptyCartPayload(notice)`
  *   8. Answer 500 on error and release the connection in `finally`
 */

export async function DELETE() {
  const guard = await requireAuth({ label: "DELETE /api/user/cart" });
  if (!guard.ok) return guard.response;

  const userId = guard.session.user.id;
  if (!userId) {
    console.warn("[CART - DELETE] ✕ session has no user id");
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const pool = await getPool();
  const conn = await pool.getConnection();

  try {
    const cartId = await resolveUserCart(conn, userId, false);
    if (!cartId) {
      return NextResponse.json(emptyCartPayload(), {
        headers: { "Cache-Control": "no-store" },
      });
    }

    await conn.beginTransaction();
    const now = getCurrentDateTime();
    const locked = await lockCartRow(conn, cartId);
    let notice: CartDiscountNotice | null = null;
    if (locked?.discount_id) {
      const row = await loadDiscountById(conn, locked.discount_id);
      notice = {
        reason: "CART_CLEARED",
        code: "CART_CLEARED",
        message: `${row ? `Your coupon ${row.code}` : "Your coupon"} was removed because the cart is empty`,
        discountCode: row?.code ?? "",
      };
    }

    await conn.query(`DELETE FROM cart_items WHERE cart_id = ?`, [cartId]);
    await conn.query(
      `UPDATE carts SET discount_id = NULL, updated_at = ? WHERE id = ?`,
      [now, cartId],
    );
    await conn.commit();

    return NextResponse.json(emptyCartPayload(notice), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    console.error("[CART - DELETE]", err);
    return NextResponse.json(
      { error: "Could not clear your cart" },
      { status: 500 },
    );
  } finally {
    conn.release();
  }
}
