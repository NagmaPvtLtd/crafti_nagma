import type { RowDataPacket } from "mysql2/promise";
import { NextRequest, NextResponse } from "next/server";

import { getPool } from "../../../../../../lib/Database/main.db";
import { apiError } from "../../../../../../utils/Api/apiResponse.util";
import { requireAuth } from "../../../../../../utils/Auth/Auth.requireRole.util";
import { addVariantToCart } from "../../../../../../utils/Cart/cart.util";
import { availableUnits } from "../../../../../../utils/Cart/stockAvailability.util";
import { MAX_CART_QUANTITY } from "../../../../../../utils/Cart/cartLimit.util";
import { effectiveStockSql } from "../../../../../../utils/Product/ProductStudio/productStudio.stock.util";
import { getCurrentDateTime } from "../../../../../../utils/ValueFetcher/getDateTime.util";
import { loadWishlist } from "../../../../../../utils/Wishlist/wishlist.util";
import { variantPersonalizationConfig } from "../../../../../../utils/Order/personalization.util";

type VariantRouteContext = {
  params: Promise<{ variantId: string }>;
};

interface MoveRow extends RowDataPacket {
  id: string;
  sku: string;
  stock: number | string;
  hide_stock: number | boolean;
  min_order_qty: number | string | null;
  max_order_qty: number | string | null;
  personalization_enabled: number | boolean;
  personalization_text_enabled: number | boolean;
  personalization_date_enabled: number | boolean;
  personalization_required: number | boolean;
  variant_status: "active" | "inactive";
  product_status: "active" | "inactive";
  moved_to_cart_at: string | null;
  in_cart_quantity: number | string;
}

/* -------------------------------------------------------------------------- */
/*  POST /api/user/wishlist/[variantId]/move-to-cart                          */
/* -------------------------------------------------------------------------- */

/**
 * Moves one saved version into the shopper's cart.
 *
 * @async
 * @function POST
 * @description One transaction: the saved row, its variant and its product are locked,
 *              the version must still be buyable (`409` otherwise), and the smallest legal
 *              order (`min_order_qty`, at least 1, capped at the maximum) is added through
 *              `addVariantToCart()` - the same helper the cart API uses, so the
 *              min/max bounds and the shared ceiling match exactly - then `moved_to_cart_at`
 *              is stamped. The row stays in the wishlist on purpose: moving a piece to the
 *              cart is not the same as giving up on it. The wishlist payload comes back, so
 *              the page never refetches.
 *
 *              `moved_to_cart_at` means "last moved", not "moved once": every later move
 *              rewrites it, so shopping for the same piece twice keeps its history honest.
 *              The card decides what to offer from the cart itself (`inCartQuantity`), not
 *              from that stamp - a version bought and later removed from the cart is
 *              available again. A request for a version already in the cart changes nothing
 *              and answers `alreadyInCart: true` instead of pretending to move it.
 *
 * @param {NextRequest} _req - Unused; the version is in the path
 * @param {Object} context - Next.js route context
 * @param {Promise<{ variantId: string }>} context.params - `product_variants.id` from the path
 *                                                  (`(await context.params).variantId`)
 *
 * @returns {Promise<NextResponse>} JSON response with the wishlist after the move:
 *   - ok: always `true`
 *   - items: every saved version, newest first - the moved row is still present, with
 *            `inCartQuantity` and `movedToCartAt`
 *   - summary: `itemCount`, `availableCount`, `unavailableCount`
 *   - variantIds: the saved variant ids
 *   - alreadyInCart: `true` only when the version was already in the cart, so nothing
 *                    was added
 *
 * @throws {400} "That version reference is not valid" - shorter than 2 or longer than 40 chars
 * @throws {400} `MIN_ORDER` - the cart line would end below `min_order_qty`
 * @throws {400} `MAX_ORDER` - the cart line would pass `max_order_qty` or the shared ceiling
 * @throws {401} Unauthorized - No session, inactive account, or a session without a user id
 * @throws {404} `NOT_SAVED` - this version is not in the wishlist
 * @throws {409} `PRODUCT_UNAVAILABLE` - the product or the version is switched off
 * @throws {409} `OUT_OF_STOCK` - `stock <= 0` or `hide_stock = 1`
 * @throws {500} "Could not move this piece to your cart" - Database failure, or the cart could
 *               not be resolved (`CART_UNAVAILABLE`)
 *
 * @description Workflow:
 *   1. Authenticate with `requireAuth()` and read the trusted user id
 *   2. Read `variantId` from the path and length-check it (2-40 chars) -> 400
 *   3. Initialize the pool, take a connection and begin a transaction
 *   4. Select the wishlist row joined to its cart, variant and product, `FOR UPDATE`,
 *      carrying the quantity already in the cart; missing -> 404 `NOT_SAVED`
 *   5. Inactive product or version -> 409 `PRODUCT_UNAVAILABLE`
 *   6. Hidden stock or `stock <= 0` -> 409 `OUT_OF_STOCK`
 *   7. Add the smallest legal order (`min_order_qty`, at least 1, capped at the maximum) with
 *      `addVariantToCart()`; any failure rolls back and is returned as-is,
 *      so `MIN_ORDER` / `MAX_ORDER` surface as 400 and `CART_UNAVAILABLE` as 500
 *   8. A version already in the cart: commit nothing, return the payload with
 *      `alreadyInCart: true`
 *   9. Stamp `moved_to_cart_at` on the wishlist row, commit
 *  10. Reload the whole wishlist, return 200 with `no-store`
 *  11. Release the connection in `finally`
 */
export async function POST(_req: NextRequest, context: VariantRouteContext) {
  const guard = await requireAuth({
    label: "POST /api/user/wishlist/[variantId]/move-to-cart",
  });
  if (!guard.ok) return guard.response;

  const userId = guard.session.user.id;
  if (!userId) return apiError(401, "VALIDATION", "Unauthorized");

  const variantId = (await context.params).variantId?.trim() ?? "";
  if (variantId.length < 2 || variantId.length > 40) {
    return apiError(400, "VALIDATION", "That version reference is not valid");
  }

  const pool = await getPool();
  const conn = await pool.getConnection();

  try {
    await conn.beginTransaction();

    const [rows] = await conn.query<MoveRow[]>(
      `SELECT wi.id,
              wi.moved_to_cart_at,
              COALESCE((SELECT ci.quantity
                          FROM cart_items ci
                         WHERE ci.cart_id = c.id
                           AND ci.variant_id = wi.variant_id), 0) AS in_cart_quantity,
              v.sku,
              ${effectiveStockSql("v")} AS stock,
              v.hide_stock,
              v.min_order_qty,
              v.max_order_qty,
              v.personalization_enabled,
              v.personalization_text_enabled,
              v.personalization_date_enabled,
              v.personalization_required,
              v.status AS variant_status,
              p.status AS product_status
         FROM wishlist_items wi
         JOIN carts c            ON c.user_id = wi.user_id
         JOIN product_variants v ON v.id = wi.variant_id
         JOIN products p         ON p.id = v.product_id
        WHERE wi.user_id = ? AND wi.variant_id = ?
        FOR UPDATE`,
      [userId, variantId],
    );

    const row = rows[0];
    if (!row) {
      await conn.rollback();
      return apiError(404, "NOT_SAVED", "This piece is not in your wishlist");
    }

    if (row.product_status !== "active" || row.variant_status !== "active") {
      await conn.rollback();
      return apiError(
        409,
        "PRODUCT_UNAVAILABLE",
        "This version is no longer available",
      );
    }

    /* The variant's effective number decides — the same rule the product page
       and the cart use. */
    const units = availableUnits({
      stock: Number(row.stock ?? 0),
      hideStock: Boolean(row.hide_stock),
      status: row.variant_status,
    });
    if (units <= 0) {
      await conn.rollback();
      return apiError(409, "OUT_OF_STOCK", "Out of stock");
    }

    /* Wishlist has no personalization inputs, so a required-personalization
       variant must be opened on its product page first. */
    const personalization = variantPersonalizationConfig(row);
    if (personalization.enabled && personalization.required) {
      await conn.rollback();
      return apiError(
        400,
        "PERSONALIZATION_REQUIRED",
        "Personalize this item on its product page before adding it to your cart",
      );
    }

    /* The card already says "in your cart" and offers no move button, so a second
       request means a stale tab or a hand-made call - never a silent no-op. It still
       moves nothing new, so answer `alreadyInCart` and let the client refresh
       instead of claiming a move that changed nothing. */
    if (Number(row.in_cart_quantity ?? 0) > 0) {
      await conn.commit();

      const payload = await loadWishlist(conn, userId);
      return NextResponse.json(
        { ...payload, alreadyInCart: true as const },
        { headers: { "Cache-Control": "no-store" } },
      );
    }

    /* A cart line can never end below the maker's minimum, so a move adds the
       smallest legal order - not a hard-coded 1 that would always fail MIN_ORDER
       on a piece sold in sets. Stock never bounds a line (see addVariantToCart). */
    const minOrder = Math.max(1, Number(row.min_order_qty ?? 1));
    const maxOrder =
      row.max_order_qty === null
        ? MAX_CART_QUANTITY
        : Math.min(Number(row.max_order_qty), MAX_CART_QUANTITY);
    const moveQuantity = Math.min(minOrder, maxOrder);

    const added = await addVariantToCart(
      conn,
      userId,
      {
        id: variantId,
        min_order_qty: row.min_order_qty,
        max_order_qty: row.max_order_qty,
      },
      moveQuantity,
    );

    if (!added.ok) {
      await conn.rollback();
      return apiError(added.status, added.code, added.error);
    }

    const now = getCurrentDateTime();
    await conn.execute(
      `UPDATE wishlist_items
          SET moved_to_cart_at = ?, updated_at = ?
        WHERE user_id = ? AND variant_id = ?`,
      [now, now, userId, variantId],
    );

    await conn.commit();

    const payload = await loadWishlist(conn, userId);
    return NextResponse.json(payload, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    try {
      await conn.rollback();
    } catch {
      /* The transaction may already be closed - the original error matters. */
    }
    console.error("[WISHLIST - MOVE TO CART - POST]", err);
    return apiError(500, "INTERNAL", "Could not move this piece to your cart");
  } finally {
    conn.release();
  }
}
