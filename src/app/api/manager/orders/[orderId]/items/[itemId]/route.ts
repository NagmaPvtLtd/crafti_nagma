import { NextRequest } from "next/server";
import type { PoolConnection, RowDataPacket } from "mysql2/promise";

import { getPool } from "../../../../../../../lib/Database/main.db";
import { auditLog } from "../../../../../../../services/AuditLog.service";
import type {
  OrderStatus,
  PaymentStatus,
} from "../../../../../../../types/Order/Order.types";
import { toNumber } from "../../../../../../../utils/Formator/toNumber.util";
import {
  apiError,
  invalidInput,
  noStore,
} from "../../../../../../../utils/Api/apiResponse.util";
import { requireManager } from "../../../../../../../utils/Auth/Auth.requireRole.util";
import { calculateRazorpayFee } from "../../../../../../../utils/Order/orderInvoice.util";
import { getCurrentDateTime } from "../../../../../../../utils/ValueFetcher/getDateTime.util";

interface OrderRow extends RowDataPacket {
  id: string;
  order_number: string;
  user_id: string | null;
  order_status: OrderStatus;
  payment_status: PaymentStatus;
  items_sub_total: number | string;
  delivery_charges: number | string;
  discount: number | string;
}

interface ItemRow extends RowDataPacket {
  id: string;
  price: number | string;
  quantity: number | string;
}

interface AggregateRow extends RowDataPacket {
  item_count: number | string;
  quantity: number | string;
  items_sub_total: number | string;
  delivery_charges: number | string;
}

type OrderSummary = {
  itemsSubTotal: number;
  totalBeforeFee: number;
  grandTotalFeeIncluded: number;
  invoice: {
    itemsSubTotal: number;
    deliveryCharges: number;
    discount: number;
    razorpayFee: number;
    totalBeforeFee: number;
    grandTotalFeeIncluded: number;
  };
  itemCount: number;
  quantity: number;
};

/**
 * Locks and loads an order row inside the caller's transaction.
 *
 * @function readPendingOrder
 * @description Selects the order's status, totals and discount with `SELECT ... FOR UPDATE`,
 *              so two edits of the same order serialise on its row until the transaction ends.
 *
 * @param {PoolConnection} conn - The open transaction connection
 * @param {string} orderId - `orders.id` to lock
 *
 * @returns {Promise<OrderRow | null>} The locked order row, or `null` when no order has that id
 */
async function readPendingOrder(
  conn: PoolConnection,
  orderId: string,
): Promise<OrderRow | null> {
  const [rows] = await conn.query<OrderRow[]>(
    `SELECT id, order_number, user_id, order_status, payment_status,
            items_sub_total, delivery_charges, discount
       FROM orders
      WHERE id = ?
      LIMIT 1
      FOR UPDATE`,
    [orderId],
  );
  return rows[0] ?? null;
}

/**
 * Recomputes and stores an order's totals from its remaining items.
 *
 * @function recalculateOrder
 * @description Aggregates the remaining `order_items` (count, quantity, subtotal) and the
 *              highest live variant delivery charge with
 *              `MAX(COALESCE(v.delivery_charges, 0))` over a `LEFT JOIN product_variants`, then
 *              writes `items_sub_total`, `delivery_charges`, `razorpay_fee`, `total_before_fee`
 *              and `grand_total_fee_included` to `orders`. The Razorpay fee is derived from the
 *              new items subtotal with `calculateRazorpayFee`; the stored discount is left
 *              untouched.
 *
 * @param {PoolConnection} conn - The open transaction connection
 * @param {OrderRow} order - The locked order row being recalculated
 * @param {string} now - Timestamp written to `orders.updated_at`
 *
 * @returns {Promise<OrderSummary>} The new totals, invoice breakdown, item count and quantity
 */
async function recalculateOrder(
  conn: PoolConnection,
  order: OrderRow,
  now: string,
): Promise<OrderSummary> {
  /* One delivery charge per order: the highest charge among the items still
     in it, matching how the order was priced when it was placed. Removing
     or editing an item must re-evaluate this, never keep the old value. */
  const [rows] = await conn.query<AggregateRow[]>(
    `SELECT COUNT(*) AS item_count,
            COALESCE(SUM(oi.quantity), 0) AS quantity,
            COALESCE(SUM(oi.total), 0) AS items_sub_total,
            COALESCE(MAX(COALESCE(v.delivery_charges, 0)), 0) AS delivery_charges
       FROM order_items oi
       LEFT JOIN product_variants v ON v.id = oi.variant_id
      WHERE oi.order_id = ?`,
    [order.id],
  );
  const aggregate = rows[0];
  const itemCount = Number(aggregate?.item_count ?? 0);
  const quantity = Number(aggregate?.quantity ?? 0);
  const itemsSubTotal = Number(
    (toNumber(aggregate?.items_sub_total) ?? 0).toFixed(2),
  );
  const deliveryCharges = Number(
    (toNumber(aggregate?.delivery_charges) ?? 0).toFixed(2),
  );
  const discount = toNumber(order.discount) ?? 0;
  const totalBeforeFee = Number(
    (itemsSubTotal + deliveryCharges - discount).toFixed(2),
  );
  const razorpayFee = calculateRazorpayFee(itemsSubTotal);
  const grandTotalFeeIncluded = Number(
    (totalBeforeFee + razorpayFee).toFixed(2),
  );

  await conn.query(
    `UPDATE orders
        SET items_sub_total = ?,
            delivery_charges = ?,
            razorpay_fee = ?,
            total_before_fee = ?,
            grand_total_fee_included = ?,
            updated_at = ?
      WHERE id = ?`,
    [
      itemsSubTotal,
      deliveryCharges,
      razorpayFee,
      totalBeforeFee,
      grandTotalFeeIncluded,
      now,
      order.id,
    ],
  );

  return {
    itemsSubTotal,
    totalBeforeFee,
    grandTotalFeeIncluded,
    invoice: {
      itemsSubTotal,
      deliveryCharges,
      discount,
      razorpayFee,
      totalBeforeFee,
      grandTotalFeeIncluded,
    },
    itemCount,
    quantity,
  };
}

/**
 * Writes an order `UPDATE` audit entry and never fails the request.
 *
 * @function logUpdate
 * @description Calls `auditLog.log` with action `UPDATE`, entity type `ORDER` and the supplied
 *              description and metadata (plus the order number); any audit failure is swallowed.
 *
 * @param {Awaited<ReturnType<typeof getPool>>} pool - Database pool used by the audit service
 * @param {string | null} managerId - Manager id from the session, or `null`
 * @param {OrderRow} order - The order the entry belongs to
 * @param {string} description - Human audit description
 * @param {Record<string, unknown>} metadata - Extra structured audit fields
 *
 * @returns {Promise<void>} Resolves whether or not the audit write succeeded
 */
async function logUpdate(
  pool: Awaited<ReturnType<typeof getPool>>,
  managerId: string | null,
  order: OrderRow,
  description: string,
  metadata: Record<string, unknown>,
): Promise<void> {
  try {
    await auditLog.log(pool, {
      userId: managerId,
      action: "UPDATE",
      entityType: "ORDER",
      entityId: order.id,
      description,
      metadata: {
        orderNumber: order.order_number,
        ...metadata,
      },
    });
  } catch {
    /* audit must never break the response */
  }
}

/**
 * Updates the quantity of one item on a pending order.
 *
 * @async
 * @function PATCH
 * @description Manager-only edit of a pending order line: the order and item rows are locked
 *              `FOR UPDATE` inside a transaction, only orders with `order_status = 'pending'` are
 *              editable, and `order_items.quantity` is rewritten together with
 *              `total = price × quantity`. The whole order is then recalculated: `items_sub_total`
 *              from the remaining items, `delivery_charges` as the highest live variant
 *              `delivery_charges` among those items, `razorpay_fee` from `calculateRazorpayFee`,
 *              and `total_before_fee` / `grand_total_fee_included` from the stored discount. After
 *              the commit an `UPDATE`/`ORDER` audit entry is written (never fatal). Read-only
 *              order response: no cache invalidation, `Cache-Control: no-store`.
 *
 * @param {NextRequest} req - The incoming HTTP request with a JSON body
 * @param {Object} context - Next.js route context
 * @param {Promise<{ orderId: string, itemId: string }>} context.params - Route parameters
 *        (`(await context.params).orderId` and `.itemId`, each trimmed and 10-40 chars)
 *
 * @body {number} quantity - New quantity, a whole number from 1 to 9999 (required)
 *
 * @returns {Promise<NextResponse>} JSON response with:
 *   - ok: `true`
 *   - orderDeleted: always `false` for PATCH
 *   - item: `id`, new `quantity` and the recalculated `total`
 *   - order: `itemsSubTotal`, `totalBeforeFee`, `grandTotalFeeIncluded`, `itemCount`,
 *     `quantity` and the `invoice` breakdown (`itemsSubTotal`, `deliveryCharges`, `discount`,
 *     `razorpayFee`, `totalBeforeFee`, `grandTotalFeeIncluded`)
 *
 * @throws {400} Validation error - an `orderId` or `itemId` outside 10-40 chars, or `quantity` not an integer 1-9999
 * @throws {401} Unauthorized - no session, revoked/expired session, or a session without a user id
 * @throws {403} Forbidden - account not active, no role assigned, or role below manager
 *               ("Only staff can edit an order")
 * @throws {404} `NOT_FOUND` - order not found; `ITEM_NOT_FOUND` - item not on this order
 * @throws {409} `ORDER_NOT_PENDING` - the order status is not `pending`
 * @throws {500} `SERVER_ERROR` "Could not update the order item" - database failure
 *
 * @description Workflow:
 *   1. Initialize server and database connection
 *   2. Require a manager session with `requireManager` (forbidden message "Only staff can edit an order") and return the guard response when it fails
 *   3. Await `context.params`, trim `orderId` and `itemId`, and reject either outside 10-40 chars with 400
 *   4. Parse the JSON body and require `quantity` to be a whole number from 1 to 9999, else 400
 *   5. Take a connection and begin a transaction
 *   6. Lock the order row with `readPendingOrder` (`SELECT ... FOR UPDATE`); missing -> 404 `NOT_FOUND`
 *   7. Return 409 `ORDER_NOT_PENDING` unless `order_status = 'pending'`
 *   8. Lock the order item scoped to the order (`SELECT ... FOR UPDATE`); missing -> 404 `ITEM_NOT_FOUND`
 *   9. Compute `total = price × quantity` (2 decimals) and update `order_items.quantity`, `total` and `updated_at`
 *   10. Recalculate the order with `recalculateOrder` (remaining items aggregate, max live variant delivery charge, Razorpay fee, totals) and update `orders`
 *   11. Commit the transaction
 *   12. Write the `UPDATE`/`ORDER` audit entry with the old and new quantity and the new totals through `logUpdate`, swallowing audit failures
 *   13. Return 200 `no-store` with `ok`, `orderDeleted: false`, the updated item and the order summary
 *   14. On error roll back and return 500 `SERVER_ERROR`; release the connection in `finally`
 */
export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ orderId: string; itemId: string }> },
) {
  const guard = await requireManager({
    label: "PATCH /api/manager/orders/[orderId]/items/[itemId]",
    forbiddenMessage: "Only staff can edit an order",
  });
  if (!guard.ok) return guard.response;

  const { orderId: rawOrderId, itemId: rawItemId } = await context.params;
  const orderId = rawOrderId.trim();
  const itemId = rawItemId.trim();

  if (orderId.length < 10 || orderId.length > 40) {
    return invalidInput({ orderId: ["A valid order id is required"] });
  }
  if (itemId.length < 10 || itemId.length > 40) {
    return invalidInput({ itemId: ["A valid order item id is required"] });
  }

  const body = await req.json().catch(() => null);
  const quantity = (body as { quantity?: unknown } | null)?.quantity;

  if (
    typeof quantity !== "number" ||
    !Number.isInteger(quantity) ||
    quantity < 1 ||
    quantity > 9999
  ) {
    return invalidInput({
      quantity: ["Send a whole number from 1 to 9999"],
    });
  }

  const pool = await getPool();
  const conn = await pool.getConnection();

  try {
    await conn.beginTransaction();

    try {
      const order = await readPendingOrder(conn, orderId);
      if (!order) {
        await conn.rollback();
        return apiError(404, "NOT_FOUND", "Order not found");
      }
      if (order.order_status !== "pending") {
        await conn.rollback();
        return apiError(
          409,
          "ORDER_NOT_PENDING",
          "Only pending orders can be edited",
        );
      }

      const [itemRows] = await conn.query<ItemRow[]>(
        `SELECT id, price, quantity
           FROM order_items
          WHERE id = ? AND order_id = ?
          LIMIT 1
          FOR UPDATE`,
        [itemId, order.id],
      );
      const item = itemRows[0];
      if (!item) {
        await conn.rollback();
        return apiError(404, "ITEM_NOT_FOUND", "Order item not found");
      }

      const price = toNumber(item.price) ?? 0;
      const total = Number((price * quantity).toFixed(2));
      const now = getCurrentDateTime();

      await conn.query(
        `UPDATE order_items
            SET quantity = ?, total = ?, updated_at = ?
          WHERE id = ? AND order_id = ?`,
        [quantity, total, now, item.id, order.id],
      );

      const summary = await recalculateOrder(conn, order, now);
      await conn.commit();

      await logUpdate(
        pool,
        guard.session.user.id ?? null,
        order,
        `Changed quantity of order ${order.order_number} item ${item.id} from ${item.quantity} to ${quantity}`,
        {
          itemId: item.id,
          fromQuantity: Number(item.quantity),
          toQuantity: quantity,
          itemsSubTotal: summary.itemsSubTotal,
          grandTotalFeeIncluded: summary.grandTotalFeeIncluded,
        },
      );

      return noStore({
        ok: true,
        orderDeleted: false,
        item: { id: item.id, quantity, total },
        order: summary,
      });
    } catch (err) {
      await conn.rollback();
      throw err;
    }
  } catch (err) {
    console.error("[MANAGER ORDER ITEM - PATCH]", err);
    return apiError(500, "SERVER_ERROR", "Could not update the order item");
  } finally {
    conn.release();
  }
}

/**
 * Removes one item from a pending order, recalculating the order or deleting it when empty.
 *
 * @async
 * @function DELETE
 * @description Manager-only removal of a pending order line. The order and item rows are locked
 *              `FOR UPDATE` inside a transaction, only orders with `order_status = 'pending'` are
 *              editable, and the item's `order_item_categories` rows are deleted before the
 *              `order_items` row. When no items remain the `orders` row itself is deleted and a
 *              `DELETE`/`ORDER` audit entry is written; otherwise the remaining order is
 *              recalculated (subtotal, delivery charge as the highest live variant charge among
 *              remaining items, Razorpay fee and totals) and an `UPDATE`/`ORDER` audit entry is
 *              written. Audit failures never break the response. No cache invalidation; the
 *              response is `Cache-Control: no-store`.
 *
 * @param {NextRequest} _req - Unused
 * @param {Object} context - Next.js route context
 * @param {Promise<{ orderId: string, itemId: string }>} context.params - Route parameters
 *        (`(await context.params).orderId` and `.itemId`, each trimmed and 10-40 chars)
 *
 * @returns {Promise<NextResponse>} JSON response with:
 *   - ok: `true`
 *   - orderDeleted: `true` when the removed item was the last one and the order row was deleted
 *   - removedItemId: the removed item id (only when `orderDeleted` is `false`)
 *   - order: `itemsSubTotal`, `totalBeforeFee`, `grandTotalFeeIncluded`, `itemCount`,
 *     `quantity` and the `invoice` breakdown (only when `orderDeleted` is `false`)
 *
 * @throws {400} Validation error - an `orderId` or `itemId` outside 10-40 chars
 * @throws {401} Unauthorized - no session, revoked/expired session, or a session without a user id
 * @throws {403} Forbidden - account not active, no role assigned, or role below manager
 *               ("Only staff can edit an order")
 * @throws {404} `NOT_FOUND` - order not found; `ITEM_NOT_FOUND` - item not on this order
 * @throws {409} `ORDER_NOT_PENDING` - the order status is not `pending`
 * @throws {500} `SERVER_ERROR` "Could not remove the order item" - database failure
 *
 * @description Workflow:
 *   1. Initialize server and database connection
 *   2. Require a manager session with `requireManager` (forbidden message "Only staff can edit an order") and return the guard response when it fails
 *   3. Await `context.params`, trim `orderId` and `itemId`, and reject either outside 10-40 chars with 400
 *   4. Take a connection and begin a transaction
 *   5. Lock the order row with `readPendingOrder` (`SELECT ... FOR UPDATE`); missing -> 404 `NOT_FOUND`
 *   6. Return 409 `ORDER_NOT_PENDING` unless `order_status = 'pending'`
 *   7. Lock the order item scoped to the order (`SELECT ... FOR UPDATE`); missing -> 404 `ITEM_NOT_FOUND`
 *   8. Delete the item's rows from `order_item_categories`
 *   9. Delete the item from `order_items`
 *   10. Count the remaining items of the order
 *   11. When none remain: delete the `orders` row, commit, write a best-effort `DELETE`/`ORDER` audit entry noting the last item was removed, and return 200 `no-store` with `ok: true` and `orderDeleted: true`
 *   12. Otherwise recalculate the order with `recalculateOrder` and commit
 *   13. Write the `UPDATE`/`ORDER` audit entry for the removed item through `logUpdate`, swallowing audit failures
 *   14. Return 200 `no-store` with `ok`, `orderDeleted: false`, `removedItemId` and the order summary
 *   15. On error roll back and return 500 `SERVER_ERROR`; release the connection in `finally`
 */
export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ orderId: string; itemId: string }> },
) {
  const guard = await requireManager({
    label: "DELETE /api/manager/orders/[orderId]/items/[itemId]",
    forbiddenMessage: "Only staff can edit an order",
  });
  if (!guard.ok) return guard.response;

  const { orderId: rawOrderId, itemId: rawItemId } = await context.params;
  const orderId = rawOrderId.trim();
  const itemId = rawItemId.trim();

  if (orderId.length < 10 || orderId.length > 40) {
    return invalidInput({ orderId: ["A valid order id is required"] });
  }
  if (itemId.length < 10 || itemId.length > 40) {
    return invalidInput({ itemId: ["A valid order item id is required"] });
  }

  const pool = await getPool();
  const conn = await pool.getConnection();

  try {
    await conn.beginTransaction();

    try {
      const order = await readPendingOrder(conn, orderId);
      if (!order) {
        await conn.rollback();
        return apiError(404, "NOT_FOUND", "Order not found");
      }
      if (order.order_status !== "pending") {
        await conn.rollback();
        return apiError(
          409,
          "ORDER_NOT_PENDING",
          "Only pending orders can be edited",
        );
      }

      const [itemRows] = await conn.query<ItemRow[]>(
        `SELECT id, price, quantity
           FROM order_items
          WHERE id = ? AND order_id = ?
          LIMIT 1
          FOR UPDATE`,
        [itemId, order.id],
      );
      const item = itemRows[0];
      if (!item) {
        await conn.rollback();
        return apiError(404, "ITEM_NOT_FOUND", "Order item not found");
      }

      const now = getCurrentDateTime();

      await conn.query(
        `DELETE FROM order_item_categories WHERE order_item_id = ?`,
        [item.id],
      );
      await conn.query(
        `DELETE FROM order_items WHERE id = ? AND order_id = ?`,
        [item.id, order.id],
      );

      const [remainingRows] = await conn.query<AggregateRow[]>(
        `SELECT COUNT(*) AS item_count
           FROM order_items
          WHERE order_id = ?`,
        [order.id],
      );
      const remaining = Number(remainingRows[0]?.item_count ?? 0);

      if (remaining === 0) {
        await conn.query(`DELETE FROM orders WHERE id = ?`, [order.id]);
        await conn.commit();

        try {
          await auditLog.log(pool, {
            userId: guard.session.user.id ?? null,
            action: "DELETE",
            entityType: "ORDER",
            entityId: order.id,
            description: `Deleted order ${order.order_number} after its last item was removed`,
            metadata: {
              orderNumber: order.order_number,
              removedItemId: item.id,
            },
          });
        } catch {
          /* audit must never break the response */
        }

        return noStore({ ok: true, orderDeleted: true });
      }

      const summary = await recalculateOrder(conn, order, now);
      await conn.commit();

      await logUpdate(
        pool,
        guard.session.user.id ?? null,
        order,
        `Removed item ${item.id} from order ${order.order_number}`,
        {
          itemId: item.id,
          itemsSubTotal: summary.itemsSubTotal,
          grandTotalFeeIncluded: summary.grandTotalFeeIncluded,
        },
      );

      return noStore({
        ok: true,
        orderDeleted: false,
        removedItemId: item.id,
        order: summary,
      });
    } catch (err) {
      await conn.rollback();
      throw err;
    }
  } catch (err) {
    console.error("[MANAGER ORDER ITEM - DELETE]", err);
    return apiError(500, "SERVER_ERROR", "Could not remove the order item");
  } finally {
    conn.release();
  }
}
