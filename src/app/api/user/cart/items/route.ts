import { NextRequest } from "next/server";

import { getPool } from "../../../../../lib/Database/main.db";
import type { CartResponse } from "../../../../../types/Cart.types";
import {
  apiError,
  invalidInput,
  noStore,
} from "../../../../../utils/Api/apiResponse.util";
import { requireAuth } from "../../../../../utils/Auth/Auth.requireRole.util";
import {
  addVariantToCart,
  buildCartPayload,
  lockCartRow,
  resolveUserCart,
  type CartVariantRow,
} from "../../../../../utils/Cart/cart.util";
import { revalidateCartDiscount } from "../../../../../utils/Discount/discountValidation.util";
import { getCurrentDateTime } from "../../../../../utils/ValueFetcher/getDateTime.util";
import { availableUnits } from "../../../../../utils/Cart/stockAvailability.util";
import { effectiveStockSql } from "../../../../../utils/Product/ProductStudio/productStudio.stock.util";
import {
  validatePersonalizationForVariant,
  variantPersonalizationConfig,
} from "../../../../../utils/Order/personalization.util";
import { cartAddSchema } from "../../../../../utils/zod/cart/cart.zod";

/* -------------------------------------------------------------------------- */
/*  POST /api/user/cart/items                                                 */
/* -------------------------------------------------------------------------- */

/**
 * Adds a variant to the signed-in user's cart, or increments its existing line.
 *
 * @async
 * @function POST
 * @description Login-first write: there is no guest cart, so only a signed-in user
 *              can add (`requireAuth()`). One line per variant (`uq_cart_variant`),
 *              and stock is checked against the total the line would hold afterwards.
 *              The variant must be active, its stock not hidden (`hide_stock`) and
 *              not zero. Stock does **not** cap the line: the resulting quantity is
 *              bounded only by the variant's optional `min_order_qty` / `max_order_qty`
 *              (default 1 and the shared `MAX_CART_QUANTITY` ceiling), because the
 *              maker reviews every order before payment.
 *              The checks and the write run inside one transaction with the line
 *              locked `FOR UPDATE`, so two tabs cannot oversell the same variant.
 *              After the write the stored coupon is revalidated with
 *              `revalidateCartDiscount`: a coupon that no longer applies is cleared
 *              and reported in `discountRemoved`. Every result returns the whole
 *              cart payload, so the client needs no refetch.
 *
 * @param {NextRequest} req - The incoming HTTP request with a JSON body
 *
 * @body {string} variantId - `product_variants.id` to add (trimmed, 2–40 characters)
 * @body {number} [quantity] - Units to add (integer 1–100, default: 1)
 * @body {Object} [personalization] - `{ text, date }` validated against the variant's
 *        personalization settings; re-adding the same variant replaces the line's value
 *
 * @returns {Promise<NextResponse>} `no-store` JSON response with:
 *   - ok: always `true`
 *   - items: the whole cart after the write (`variantId`, `sku`, `productName`,
 *            `productCode`, `name`, `imageUrl`, `price`, `compareAtPrice`,
 *            `quantity`, `lineTotal`, `personalizationData`, `stock`, `minOrderQty`,
 *            `maxOrderQty`, `status`, `available`)
 *   - summary: `itemCount`, `quantity`, `subtotal` — available lines only
 *   - pricing: the paise breakdown after the coupon
 *   - discount: the applied coupon view, or `null`
 *   - discountRemoved: a removal notice, or `null`
 *
 * @throws {400} Validation failed - malformed body or a `variantId` outside 2–40 chars
 * @throws {400} `"Out of stock"` - the variant is active but its `stock` is 0
 * @throws {400} `"Minimum order for this piece is N"` - the resulting line is below
 *               `min_order_qty`
 * @throws {400} `"You can order up to N of this piece at a time"` - the resulting line is above
 *               `max_order_qty`
 * @throws {400} `PERSONALIZATION_REQUIRED` / `PERSONALIZATION_INVALID` - the personalization
 *               payload is missing for a required variant or does not satisfy its settings
 * @throws {401} Unauthorized - No session, inactive account, or a session without a user id
 * @throws {409} The variant does not exist ("This variant is no longer available")
 * @throws {409} The variant is inactive or its stock is hidden ("This variant is not available
 *               right now")
 * @throws {500} Database failure, or the cart could not be resolved
 *
 * @description Workflow:
 *   1. Authenticate the request with `requireAuth()` and read the trusted user id
 *      from `guard.session.user`
 *   2. Parse the JSON body and validate it with `cartAddSchema`; a failure returns
 *      `invalidInput()` (400 `{ error, details }`)
 *   3. Initialize the database pool with `getPool()` and take a connection
 *   4. Begin a transaction on the connection
 *   5. Select `id`, `stock`, `hide_stock`, `min_order_qty`, `max_order_qty` and `status` from
 *      `product_variants` for `variantId`
 *   6. Return 409 when the variant is missing, 409 when `status = 'inactive'`, and 409 when
 *      `hide_stock` is on
 *   7. Read `stock` as a number and return 400 `"Out of stock"` when it is 0 or less
 *   8. Add the units through `addVariantToCart(conn, userId, variant, quantity)` - the one
 *      helper that writes `cart_items`, shared with the wishlist's move-to-cart. It resolves
 *      or creates the active cart, locks the line `FOR UPDATE`, reads its `quantity` (0 when
 *      absent), applies the bounds below and bumps `carts.updated_at`
 *   9. Map its failure result as-is: 400 `MIN_ORDER` when the result is below the variant's
 *      `min_order_qty` (default 1), 400 `MAX_ORDER` when it passes `max_order_qty` or the
 *      `MAX_CART_QUANTITY` (100) ceiling, 500 `CART_UNAVAILABLE` when the cart cannot be
 *      resolved
 *   10. Revalidate the stored coupon with `revalidateCartDiscount`; an invalid
 *       coupon is cleared and returned as a notice
 *   11. Commit the transaction
 *   12. Build the cart payload with `buildCartPayload` (items, summary, pricing,
 *       discount and discountRemoved)
 *   13. Return 200 `no-store` response with the cart payload
 *   14. Roll back the transaction and release the connection on error
 */
export async function POST(req: NextRequest) {
  const guard = await requireAuth({ label: "POST /api/user/cart/items" });
  if (!guard.ok) return guard.response;

  const userId = guard.session.user.id;
  if (!userId) {
    console.warn("[CART - ITEMS - POST] ✕ session has no user id");
    return noStore({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await req.json().catch(() => null);
  const parsed = cartAddSchema.safeParse(body);
  if (!parsed.success) {
    const personalizationIssue = parsed.error.issues.find(
      (issue) => issue.path[0] === "personalization",
    );
    if (personalizationIssue) {
      return apiError(
        400,
        "PERSONALIZATION_INVALID",
        personalizationIssue.message,
      );
    }
    return invalidInput(parsed.error.flatten().fieldErrors);
  }

  const { variantId, quantity } = parsed.data;

  const pool = await getPool();
  const conn = await pool.getConnection();

  try {
    await conn.beginTransaction();

    const activeCartId = await resolveUserCart(conn, userId, true);
    if (!activeCartId) {
      await conn.rollback();
      return noStore(
        { error: "Could not resolve your cart" },
        { status: 500 },
      );
    }
    await lockCartRow(conn, activeCartId);

    const [variantRows] = await conn.query<CartVariantRow[]>(
      `SELECT v.id, ${effectiveStockSql("v")} AS stock,
              v.hide_stock, v.min_order_qty, v.max_order_qty, v.status,
              v.personalization_enabled, v.personalization_text_enabled,
              v.personalization_date_enabled, v.personalization_required
         FROM product_variants v
        WHERE v.id = ?
        LIMIT 1`,
      [variantId],
    );

    const variant = variantRows[0];
    if (!variant) {
      await conn.rollback();
      return noStore(
        { error: "This variant is no longer available" },
        { status: 409 },
      );
    }

    /* A hidden variant is sold out from the shopper's point of view, even when
       the manager kept the stock number. */
    if (variant.status !== "active" || Boolean(variant.hide_stock)) {
      await conn.rollback();
      return noStore(
        { error: "This variant is not available right now" },
        { status: 409 },
      );
    }

    /* The variant's effective number decides. Same helper the product page and
       the cart use, so the two can never disagree. */
    const stock = availableUnits({
      stock: Number(variant.stock ?? 0),
      hideStock: Boolean(variant.hide_stock),
      status: variant.status,
    });
    if (stock <= 0) {
      await conn.rollback();
      return noStore({ error: "Out of stock" }, { status: 400 });
    }

    const personalization = validatePersonalizationForVariant(
      parsed.data.personalization ?? null,
      variantPersonalizationConfig(variant),
    );
    if (!personalization.ok) {
      await conn.rollback();
      return apiError(400, personalization.code, personalization.error);
    }

    const added = await addVariantToCart(
      conn,
      userId,
      variant,
      quantity,
      personalization.value,
    );
    if (!added.ok) {
      await conn.rollback();
      return noStore(
        { error: added.error },
        { status: added.status },
      );
    }

    const now = getCurrentDateTime();
    const { notice } = await revalidateCartDiscount(conn, {
      cartId: added.cartId,
      userId,
      now,
      mode: "cart",
    });

    await conn.commit();

    const payload: CartResponse = await buildCartPayload(conn, {
      cartId: added.cartId,
      userId,
      now,
      notice,
    });

    return noStore(payload);
  } catch (err) {
    try {
      await conn.rollback();
    } catch {
      /* The transaction may already be closed — the original error matters. */
    }
    console.error("[CART - ITEMS - POST]", err);
    return noStore(
      { error: "Could not add this item to your cart" },
      { status: 500 },
    );
  } finally {
    conn.release();
  }
}
