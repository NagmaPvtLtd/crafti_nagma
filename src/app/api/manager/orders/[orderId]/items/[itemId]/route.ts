import { NextRequest } from "next/server";
import type { RowDataPacket } from "mysql2/promise";

import { getPool } from "../../../../../../../lib/Database/main.db";
import { auditLog } from "../../../../../../../services/AuditLog.service";
import { toNumber } from "../../../../../../../utils/Formator/toNumber.util";
import {
  apiError,
  invalidInput,
  noStore,
} from "../../../../../../../utils/Api/apiResponse.util";
import { requireManager } from "../../../../../../../utils/Auth/Auth.requireRole.util";
import {
  lockOrderForUpdate,
  logOrderUpdate,
  recalculateOrderTotals,
} from "../../../../../../../utils/Order/orderRecalculate.util";
import { getCurrentDateTime } from "../../../../../../../utils/ValueFetcher/getDateTime.util";
import { releaseRedemption } from "../../../../../../../utils/Discount/discountRedemption.util";

interface ItemRow extends RowDataPacket {
  id: string;
  price: number | string;
  quantity: number | string;
}

interface CountRow extends RowDataPacket {
  item_count: number | string;
}

/**
 * Updates the quantity of one item on a pending order.
 *
 * @async
 * @function PATCH
 * @description Manager-only edit of a pending order line: the order and item rows are locked
 *              `FOR UPDATE` inside a transaction, only orders with `order_status = 'pending'` are
 *              editable, and `order_items.quantity` is rewritten together with
 *              `total = price × quantity`. The line's `extra_charges` stay as stored (a one-time
 *              charge never multiplies with quantity). The whole order is then recalculated by the
 *              shared `recalculateOrderTotals` helper: `items_sub_total` from goods only,
 *              `delivery_charges` as the highest live variant charge, extra charges added into
 *              `total_before_fee`, and `razorpay_fee` calculated on `total_before_fee`. After the
 *              commit an `UPDATE`/`ORDER` audit entry is written (never fatal).
 *
 * @body {number} quantity - New quantity, a whole number from 1 to 9999 (required)
 *
 * @returns {Promise<NextResponse>} `no-store` JSON with `ok`, `orderDeleted: false`, the updated
 *          `item` (`id`, `quantity`, `total`) and the recalculated `order` summary/invoice.
 *
 * @throws {400} Validation error - invalid ids or quantity
 * @throws {401/403} Manager session required
 * @throws {404} `NOT_FOUND` / `ITEM_NOT_FOUND`
 * @throws {409} `ORDER_NOT_PENDING`
 * @throws {500} `SERVER_ERROR` - database failure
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
      const order = await lockOrderForUpdate(conn, orderId);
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

      const summary = await recalculateOrderTotals(conn, order, now);
      await conn.commit();

      await logOrderUpdate(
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
 *              `order_items` row. When no items remain the order's reserved coupon redemption is
 *              released (`releaseRedemption`, reason "Order deleted by manager"), then the
 *              `orders` row itself is deleted and a `DELETE`/`ORDER` audit entry is written;
 *              otherwise the remaining order is
 *              recalculated with the shared `recalculateOrderTotals` helper (goods subtotal,
 *              delivery charge, extra charges and Razorpay fee on the pre-fee total) and an
 *              `UPDATE`/`ORDER` audit entry is written. Audit failures never break the response.
 *
 * @returns {Promise<NextResponse>} `no-store` JSON with `ok`, `orderDeleted`, `removedItemId`
 *          (when not deleted) and the recalculated `order` summary.
 *
 * @throws {400} Validation error - invalid ids
 * @throws {401/403} Manager session required
 * @throws {404} `NOT_FOUND` / `ITEM_NOT_FOUND`
 * @throws {409} `ORDER_NOT_PENDING`
 * @throws {500} `SERVER_ERROR` - database failure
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
      const order = await lockOrderForUpdate(conn, orderId);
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

      const [remainingRows] = await conn.query<CountRow[]>(
        `SELECT COUNT(*) AS item_count
           FROM order_items
          WHERE order_id = ?`,
        [order.id],
      );
      const remaining = Number(remainingRows[0]?.item_count ?? 0);

      if (remaining === 0) {
        await releaseRedemption(conn, {
          orderId: order.id,
          reason: "Order deleted by manager",
          now,
        });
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

      const summary = await recalculateOrderTotals(conn, order, now);
      await conn.commit();

      await logOrderUpdate(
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
