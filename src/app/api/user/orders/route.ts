import type { RowDataPacket } from "mysql2/promise";

import { getPool } from "../../../../lib/Database/main.db";
import { auditLog } from "../../../../services/AuditLog.service";
import { notificationService } from "../../../../services/Notification.service";
import { setting } from "../../../../services/Setting.service";
import type {
  PersonalizationData,
  PlaceOrderResponse,
} from "../../../../types/Order/Order.types";
import type { PricingBreakdown } from "../../../../types/Discount/discount.types";
import { apiError, noStore } from "../../../../utils/Api/apiResponse.util";
import { requireAuth } from "../../../../utils/Auth/Auth.requireRole.util";
import { lockCartRow, resolveUserCart } from "../../../../utils/Cart/cart.util";
import { availableUnits } from "../../../../utils/Cart/stockAvailability.util";
import { applyDiscount } from "../../../../utils/Discount/applyDiscount.util";
import {
  loadDiscountById,
  type PricingBasis,
} from "../../../../utils/Discount/discountValidation.util";
import { reserveRedemptionForOrder } from "../../../../utils/Discount/discountRedemption.util";
import {
  paiseToRupees,
  paiseToRupeesDecimal,
  parseDecimalToPaise,
} from "../../../../utils/Discount/money.util";
import { toNumber } from "../../../../utils/Formator/toNumber.util";
import { generateULID } from "../../../../utils/generateULID.util";
import {
  validatePersonalizationForVariant,
  variantPersonalizationConfig,
} from "../../../../utils/Order/personalization.util";
import { snapshotOrderItemCategories } from "../../../../utils/Order/orderSnapshot.util";
import { loadUserOrders } from "../../../../utils/Order/orders.util";
import { effectiveStockSql } from "../../../../utils/Product/ProductStudio/productStudio.stock.util";
import {
  missingCheckoutProfileFields,
  type CheckoutProfileField,
} from "../../../../utils/Profile/profileCheckout.util";
import { getCurrentDateTime } from "../../../../utils/ValueFetcher/getDateTime.util";

/* -------------------------------------------------------------------------- */
/*  POST /api/user/orders — place the active cart as an order                 */
/* -------------------------------------------------------------------------- */

/**
 * Places the signed-in user's cart as an order, after the profile gate passes.
 *
 * @async
 * @function POST
 * @description Turns the active cart into one `orders` row plus one `order_items`
 *              snapshot per line. The profile gate runs first: while any checkout
 *              field is empty the handler writes nothing and answers 409
 *              `PROFILE_INCOMPLETE` with the list of missing fields, which the
 *              cart UI uses to ask only for what is left. A cart with no buyable
 *              line is refused, and so is a cart that still holds a line whose
 *              variant was switched off or went out of stock. Prices, names and
 *              SKUs are copied from `product_variants` inside the same
 *              transaction, the product's categories are snapshotted onto each
 *              line, and the cart is emptied once the order is committed.
 *              Stock is not a ceiling (the maker reviews every order before
 *              payment), so placement does not change `product_variants.stock`.
 *              Each line's saved personalization is validated against its
 *              variant's current settings and copied into `order_items.personalization_data`.
 *              When the locked cart has a coupon, the `backend:discount` toggle is
 *              checked and the redemption is reserved with `reserveRedemptionForOrder`
 *              inside the order transaction (status `reserved`, frozen rule snapshot,
 *              `discount_redemptions` row and event); the order is priced with
 *              `applyDiscount` in integer paise. When the toggle is OFF or the
 *              coupon fails validation the cart coupon is cleared, nothing is
 *              ordered, and the route answers 409 `DISCOUNT_UNAVAILABLE` with
 *              `reason`, `message` (on validation failure) and `discountCode`.
 *              `total_before_fee` is `items_sub_total + delivery_charges - discount`
 *              (extra charges start at 0), and the Razorpay fee is 2% of
 *              `total_before_fee` plus 18% GST net of any fee coupon, stored on
 *              `orders.razorpay_fee`; `grand_total_fee_included` is the amount the
 *              shopper pays. After commit it writes an audit row and
 *              counts every `pending` order, then creates an `order_placed`
 *              in-app notification for the manager role (manager, admin and
 *              super_admin) saying how many pending orders the store has; both
 *              failures are logged and never fail the order.
 *
 * @returns {Promise<NextResponse>} `no-store` JSON response with:
 *   - ok: always `true`
 *   - orderId: the new `orders.id`
 *   - orderNumber: the human-readable order number
 *   - grandTotalFeeIncluded: the amount the shopper pays in rupees,
 *            `total_before_fee + razorpay_fee`
 *   - discountApplied (only when a coupon was used): `code`, `appliesTo` and
 *            `discountPaise`
 *
 * @throws {401} Unauthorized - No session, inactive account, or no session id
 * @throws {403} `PLACE_ORDER_CLOSED` - The `backend:place_order` toggle (`BACKEND_PLACE_ORDER`) is off; no order is placed
 * @throws {404} `PROFILE_NOT_FOUND` - The session id no longer exists in `users`
 * @throws {400} `CART_EMPTY` - The user has no cart, or no buyable line in it
 * @throws {409} `PROFILE_INCOMPLETE` - A checkout profile field is still empty; `missing` lists them
 * @throws {409} `CART_UNAVAILABLE` - A line's variant is inactive or out of stock
 * @throws {409} `PERSONALIZATION_REQUIRED` / `PERSONALIZATION_INVALID` - A line's saved
 *               personalization no longer satisfies its variant's settings
 * @throws {409} `DISCOUNT_UNAVAILABLE` - The `backend:discount` toggle is OFF or the
 *               cart's coupon failed validation; body carries `reason` and `discountCode`
 * @throws {500} Database failure while reading the profile, cart or order tables
 *
 * @description Workflow:
 *   1. Authenticate the request with `requireAuth()` and read the trusted user id
 *   2. Check the `BACKEND_PLACE_ORDER` (`backend:place_order`) toggle; answer 403 `PLACE_ORDER_CLOSED` when it is off
 *   3. Initialize the database pool and take a connection
 *   4. Select the eight checkout fields plus `landmark` from `users`
 *   5. Answer 409 `PROFILE_INCOMPLETE` with `missingCheckoutProfileFields()` when a field is empty
 *   6. Resolve the active cart without creating one; answer 400 `CART_EMPTY` when it is absent
 *   7. Begin the transaction, lock the cart row with `lockCartRow` and read its `discount_id`
 *   8. Lock and read the cart lines joined to `product_variants` and `products`
 *   9. Answer 409 `CART_UNAVAILABLE` when a line's variant is inactive, hidden or out of stock
 *   9b. Validate every line's personalization against its variant settings; an invalid line returns 409
 *   10. Sum the line totals in paise and take the highest variant delivery charge as `deliveryFeePaise`
 *   11. When the cart has a coupon: check `setting.isBackendDiscount` and reserve the redemption with `reserveRedemptionForOrder`; on a disabled or invalid coupon clear `carts.discount_id`, commit and answer 409 `DISCOUNT_UNAVAILABLE`
 *   12. Price the order with `applyDiscount` (or no discount) to get `items_sub_total`, `delivery_charges`, `discount` (items plus delivery discount in rupees), `razorpay_fee` (net), `total_before_fee` and `grand_total_fee_included`
 *   13. Insert the `orders` row (`pending` / `pending`, shipping columns from the profile)
 *   14. Insert one `order_items` row per line with the price, name, SKU and personalization snapshot
 *   15. Copy each product's categories with `snapshotOrderItemCategories()`
 *   16. Delete the cart lines and clear `carts.discount_id` with `updated_at = now`
 *   17. Commit
 *   18. Write an ORDER_CREATED / ORDER audit row, swallowing any audit error
 *   19. Count every `pending` order and create the `order_placed` notification
 *       for active manager/admin/super_admin accounts saying
 *       `You got X pending orders` in a try/catch
 *   20. Return 201 `no-store` response with the order id, number, grand total and, when a coupon was used, `discountApplied`
 *   21. Roll back and release the connection on error
 */
export async function POST() {
  const guard = await requireAuth({ label: "POST /api/user/orders" });
  if (!guard.ok) return guard.response;

  const userId = guard.session.user.id;
  if (!userId) {
    return apiError(401, "UNAUTHORIZED", "Sign in to place an order");
  }

  const pool = await getPool();

  /* Place-order gate: the `BACKEND_PLACE_ORDER` toggle must be ON. The row
     is auto-created with default `false` on first check, so orders stay
     closed until a super admin turns the toggle on in settings. */
  const placeOrder = await setting.isBackendPlaceOrder(pool);
  console.log(
    `[ORDERS - POST] ➤ toggle "${placeOrder.name}" = ${placeOrder.value}`,
  );
  if (!placeOrder.value) {
    return apiError(
      403,
      "PLACE_ORDER_CLOSED",
      "Placing orders is currently closed",
    );
  }

  const conn = await pool.getConnection();

  try {
    const [profileRows] = await conn.query<CheckoutProfileRow[]>(
      `SELECT first_name, last_name, phone, email,
              address_line_1, address_line_2, landmark,
              city, state, postal_code, country
         FROM users
        WHERE id = ?
        LIMIT 1`,
      [userId],
    );

    const profile = profileRows[0];
    if (!profile) {
      return apiError(
        404,
        "PROFILE_NOT_FOUND",
        "Your account could not be found",
      );
    }

    const missing: CheckoutProfileField[] =
      missingCheckoutProfileFields(profile);
    if (missing.length > 0) {
      return noStore(
        {
          error:
            "Add the missing details to your profile before placing the order",
          code: "PROFILE_INCOMPLETE",
          missing,
        },
        { status: 409 },
      );
    }

    const cartId = await resolveUserCart(conn, userId, false);
    if (!cartId) {
      return apiError(400, "CART_EMPTY", "Your cart is empty");
    }

    await conn.beginTransaction();

    const lockedCart = await lockCartRow(conn, cartId);
    const cartDiscountId = lockedCart?.discount_id ?? null;

    const [lineRows] = await conn.query<OrderLineRow[]>(
      `SELECT ci.variant_id,
              ci.quantity,
              ci.personalization_data,
              v.product_id,
              v.sku,
              v.name AS variant_name,
              v.price,
              ${effectiveStockSql("v")} AS stock,
              v.hide_stock,
              v.status,
              v.personalization_enabled,
              v.personalization_text_enabled,
              v.personalization_date_enabled,
              v.personalization_required,
              p.name AS product_name,
              v.delivery_charges AS variant_delivery_charges
         FROM cart_items ci
         JOIN product_variants v ON v.id = ci.variant_id
         JOIN products p ON p.id = v.product_id
        WHERE ci.cart_id = ?
        ORDER BY ci.created_at ASC, ci.id ASC
        FOR UPDATE`,
      [cartId],
    );

    if (lineRows.length === 0) {
      await conn.rollback();
      return apiError(400, "CART_EMPTY", "Your cart is empty");
    }

    const unavailable = lineRows.filter((row) => {
      const status: "active" | "inactive" =
        row.status === "inactive" ? "inactive" : "active";
      return (
        availableUnits({
          stock: Number(row.stock ?? 0),
          hideStock: Boolean(row.hide_stock),
          status,
        }) <= 0
      );
    });

    if (unavailable.length > 0) {
      await conn.rollback();
      return apiError(
        409,
        "CART_UNAVAILABLE",
        `Remove the unavailable item${unavailable.length > 1 ? "s" : ""} from your cart first`,
      );
    }

    /* Personalization must still satisfy the variant's current settings when
       the order is placed (the manager may have changed them after add-to-cart). */
    const resolvedLines: {
      row: OrderLineRow;
      personalizationData: PersonalizationData | null;
    }[] = [];
    for (const row of lineRows) {
      const result = validatePersonalizationForVariant(
        row.personalization_data,
        variantPersonalizationConfig(row),
      );
      if (!result.ok) {
        await conn.rollback();
        return apiError(
          409,
          result.code,
          `${row.product_name}: ${result.error}. Update the item in your cart and try again.`,
        );
      }
      resolvedLines.push({ row, personalizationData: result.value });
    }

    const orderId = generateULID("ord");
    const orderNumber = generateULID({ prefix: "ORD", monotonic: true });
    const now = getCurrentDateTime();

    let itemsSubtotalPaise = 0;
    const snapshots = resolvedLines.map(({ row, personalizationData }) => {
      const price = toNumber(row.price) ?? 0;
      const quantity = Number(row.quantity ?? 0);
      const lineTotal = Number((price * quantity).toFixed(2));
      itemsSubtotalPaise += parseDecimalToPaise(row.price) * quantity;

      return { row, price, quantity, lineTotal, personalizationData };
    });

    const deliveryFeePaise = Math.max(
      0,
      ...lineRows.map((row) =>
        parseDecimalToPaise(row.variant_delivery_charges ?? 0),
      ),
    );

    const basis: PricingBasis = {
      itemsSubtotalPaise,
      deliveryFeePaise,
      hasAvailableLines: true,
    };

    let pricing: PricingBreakdown;
    let discountApplied: PlaceOrderResponse["discountApplied"] = null;

    if (cartDiscountId) {
      const gate = await setting.isBackendDiscount(conn);
      if (!gate.value) {
        const row = await loadDiscountById(conn, cartDiscountId);
        await conn.query(
          `UPDATE carts SET discount_id = NULL, updated_at = ? WHERE id = ?`,
          [now, cartId],
        );
        await conn.commit();
        return noStore(
          {
            error: "Coupons are currently disabled",
            code: "DISCOUNT_UNAVAILABLE",
            reason: "DISCOUNT_DISABLED",
            discountCode: row?.code ?? "",
          },
          { status: 409 },
        );
      }

      const reserved = await reserveRedemptionForOrder(conn, {
        discountId: cartDiscountId,
        userId,
        orderId,
        basis,
        now,
      });
      if (!reserved.ok) {
        await conn.query(
          `UPDATE carts SET discount_id = NULL, updated_at = ? WHERE id = ?`,
          [now, cartId],
        );
        await conn.commit();
        return noStore(
          {
            error: reserved.message,
            code: "DISCOUNT_UNAVAILABLE",
            reason: reserved.reason,
            discountCode: reserved.discountCode ?? "",
          },
          { status: 409 },
        );
      }
      pricing = reserved.pricing;
      discountApplied = {
        code: reserved.discountCode,
        appliesTo: reserved.appliesTo,
        discountPaise: reserved.discountAmountPaise,
      };
    } else {
      pricing = applyDiscount({
        itemsSubtotalPaise,
        deliveryFeePaise,
        discount: null,
      });
    }

    const totalBeforeFee = paiseToRupees(pricing.totalBeforeFeePaise);
    const grandTotalFeeIncluded = paiseToRupees(pricing.grandTotalPaise);

    await conn.query(
      `INSERT INTO orders
              (id, order_number, user_id,
               shipping_first_name, shipping_last_name, shipping_phone, shipping_email,
               shipping_address_line_1, shipping_address_line_2, shipping_landmark,
               shipping_city, shipping_state, shipping_postal_code, shipping_country,
               items_sub_total, delivery_charges, discount, razorpay_fee,
               total_before_fee, grand_total_fee_included,
               order_status, payment_status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', 'pending', ?)`,
      [
        orderId,
        orderNumber,
        userId,
        profile.first_name,
        profile.last_name || null,
        profile.phone,
        profile.email,
        profile.address_line_1,
        profile.address_line_2 || null,
        profile.landmark || null,
        profile.city,
        profile.state,
        profile.postal_code,
        profile.country || "India",
        paiseToRupeesDecimal(pricing.itemsSubtotalPaise),
        paiseToRupeesDecimal(pricing.deliveryFeePaise),
        paiseToRupeesDecimal(
          pricing.itemsDiscountPaise + pricing.deliveryDiscountPaise,
        ),
        paiseToRupeesDecimal(pricing.razorpayFeeNetPaise),
        paiseToRupeesDecimal(pricing.totalBeforeFeePaise),
        paiseToRupeesDecimal(pricing.grandTotalPaise),
        now,
      ],
    );

    for (const { row, price, quantity, lineTotal, personalizationData } of snapshots) {
      const orderItemId = generateULID("oit");

      await conn.query(
        `INSERT INTO order_items
                (id, order_id, product_id, variant_id,
                 product_name, variant_name, sku, price, quantity, total,
                 personalization_data, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          orderItemId,
          orderId,
          row.product_id,
          row.variant_id,
          row.product_name,
          row.variant_name?.trim() || null,
          row.sku,
          price,
          quantity,
          lineTotal,
          personalizationData ? JSON.stringify(personalizationData) : null,
          now,
        ],
      );

      await snapshotOrderItemCategories(conn, orderItemId, row.product_id, now);
    }

    await conn.query(`DELETE FROM cart_items WHERE cart_id = ?`, [cartId]);
    await conn.query(
      `UPDATE carts SET discount_id = NULL, updated_at = ? WHERE id = ?`,
      [now, cartId],
    );

    await conn.commit();

    try {
      await auditLog.log(pool, {
        userId,
        action: "ORDER_CREATED",
        entityType: "ORDER",
        entityId: orderId,
        description: `Order ${orderNumber} placed. [id=${orderId}, items=${snapshots.length}, grandTotal=${grandTotalFeeIncluded}]`,
        metadata: {
          orderNumber,
          lines: snapshots.length,
          totalBeforeFee,
          grandTotalFeeIncluded,
        },
      });
    } catch {
      /* audit must never break the response */
    }

    try {
      const [pendingRows] = await pool.query<PendingCountRow[]>(
        `SELECT COUNT(*) AS total
           FROM orders
          WHERE order_status = 'pending'`,
      );
      const pendingCount = Number(pendingRows[0]?.total ?? 0);

      await notificationService.create(pool, {
        audience: { role: "manager" },
        type: "order_placed",
        title: "Pending orders",
        body: `You got ${pendingCount} pending order${pendingCount === 1 ? "" : "s"}`,
        link: "/manager/orders",
        metadata: {
          orderId,
          orderNumber,
          customerId: userId,
          itemCount: snapshots.length,
          grandTotalFeeIncluded,
          pendingCount,
        },
      });
    } catch (err) {
      /* a notification failure must never break the order response */
      console.error("[ORDERS - POST] notification failed:", err);
    }

    const payload: PlaceOrderResponse = {
      ok: true,
      orderId,
      orderNumber,
      grandTotalFeeIncluded,
      ...(discountApplied ? { discountApplied } : {}),
    };

    return noStore(payload, { status: 201 });
  } catch (err) {
    try {
      await conn.rollback();
    } catch {
      /* the transaction may already be closed - the original error matters */
    }
    console.error("[ORDERS - POST]", err);
    return apiError(500, "SERVER_ERROR", "Could not place your order");
  } finally {
    conn.release();
  }
}

/** Total pending orders returned by the notification count query. */
interface PendingCountRow extends RowDataPacket {
  total: number | string;
}

/** The profile columns the order copies into its shipping snapshot. */
interface CheckoutProfileRow extends RowDataPacket {
  first_name: string;
  last_name: string | null;
  phone: string | null;
  email: string;
  address_line_1: string | null;
  address_line_2: string | null;
  landmark: string | null;
  city: string | null;
  state: string | null;
  postal_code: string | null;
  country: string | null;
}

/** One locked cart line with what the order item snapshot needs. */
interface OrderLineRow extends RowDataPacket {
  variant_id: string;
  product_id: string;
  quantity: number | string;
  sku: string;
  variant_name: string | null;
  product_name: string;
  price: number | string;
  stock: number | string;
  hide_stock: number | boolean;
  status: "active" | "inactive";
  personalization_data: unknown;
  personalization_enabled: number | boolean;
  personalization_text_enabled: number | boolean;
  personalization_date_enabled: number | boolean;
  personalization_required: number | boolean;
  variant_delivery_charges: number | string | null;
}

/* -------------------------------------------------------------------------- */
/*  GET /api/user/orders — the shopper's own order list                       */
/* -------------------------------------------------------------------------- */

/**
 * Lists the signed-in shopper's orders, newest first, with every line.
 *
 * @async
 * @function GET
 * @description Reads `orders` joined to `order_items`, `product_variants` and
 *              `products` for the trusted session user only. The variant and
 *              product joins are optional by design: a deleted or deactivated
 *              piece must not hide a past order, so its name, SKU and price come
 *              from the `order_items` snapshot instead. Each line carries a
 *              `state` (`available`, `unavailable`, `deleted`) so the page can
 *              explain why it can no longer be opened. Photos fall back from the
 *              variant's first photo to the product's first photo, and the whole
 *              response is `no-store` because it is per-shopper history. Each
 *              `invoice` block carries the stored money breakdown:
 *              `totalBeforeFee` is `itemsSubTotal + deliveryCharges - discount + extraCharges`
 *              before the fee, the Razorpay fee is calculated on that pre-fee total,
 *              and the shopper pays `grandTotalFeeIncluded`. Each item also carries
 *              `personalizationData` and `extraCharges`.
 *
 * @returns {Promise<NextResponse>} `no-store` JSON response with:
 *   - ok: always `true`
 *   - orders: newest first; each has `id`, `orderNumber`, `placedAt`,
 *             `orderStatus`, `paymentStatus`, `itemsSubTotal`, `totalBeforeFee`,
 *             `grandTotalFeeIncluded`, `invoice` (`itemsSubTotal`,
 *             `deliveryCharges`, `discount`, `extraCharges`, `razorpayFee`,
 *             `totalBeforeFee`, `grandTotalFeeIncluded`), `itemCount`,
 *             `quantity`, `shipping`, `cancelRequest` (newest
 *             `order_cancel_requests` row as `{ id, status, reason,
 *             requestedAt, decidedAt }`, or `null`) and `items` (`productName`,
 *             `variantName`, `sku`, `imageUrl`, `price`, `quantity`, `total`,
 *             `extraCharges`, `personalizationData`, `state`, `reason`)
 *
 * @throws {401} Unauthorized - No session, inactive account, or no session id
 * @throws {500} `SERVER_ERROR` - Database failure while reading the order tables
 *
 * @description Workflow:
 *   1. Authenticate the request with `requireAuth()` and read the trusted user id
 *   2. Initialize the database pool with `getPool()` and take a connection
 *   3. Load the orders and their lines with `loadUserOrders(conn, userId)`
 *   4. Return 200 `no-store` response with `{ ok, orders }`
 *   5. Release the connection in `finally`
 */
export async function GET() {
  const guard = await requireAuth({ label: "GET /api/user/orders" });
  if (!guard.ok) return guard.response;

  const userId = guard.session.user.id;
  if (!userId) {
    return apiError(401, "UNAUTHORIZED", "Sign in to see your orders");
  }

  const pool = await getPool();
  const conn = await pool.getConnection();

  try {
    const payload = await loadUserOrders(conn, userId);
    return noStore(payload);
  } catch (err) {
    console.error("[ORDERS - GET]", err);
    return apiError(500, "SERVER_ERROR", "Could not load your orders");
  } finally {
    conn.release();
  }
}
