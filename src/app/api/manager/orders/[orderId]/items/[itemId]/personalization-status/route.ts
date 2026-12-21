import { NextRequest } from "next/server";
import type { RowDataPacket } from "mysql2/promise";

import { getPool } from "../../../../../../../../lib/Database/main.db";
import {
  apiError,
  invalidInput,
  noStore,
} from "../../../../../../../../utils/Api/apiResponse.util";
import { requireManager } from "../../../../../../../../utils/Auth/Auth.requireRole.util";
import { normalizePersonalizationData } from "../../../../../../../../utils/Order/personalization.util";
import {
  lockOrderForUpdate,
  logOrderUpdate,
  recalculateOrderTotals,
} from "../../../../../../../../utils/Order/orderRecalculate.util";
import { getCurrentDateTime } from "../../../../../../../../utils/ValueFetcher/getDateTime.util";
import { orderItemPersonalizationStatusSchema } from "../../../../../../../../utils/zod/order/orderItemPersonalizationStatus.zod";

interface ItemRow extends RowDataPacket {
  id: string;
  personalization_data: unknown;
  extra_charges: number | string;
}

/* -------------------------------------------------------------------------- */
/*  PATCH /api/manager/orders/[orderId]/items/[itemId]/personalization-status */
/* -------------------------------------------------------------------------- */

/**
 * Accepts or rejects the personalization on a pending order line.
 *
 * @async
 * @function PATCH
 * @description Manager-only decision on a personalized line of a pending order.
 *              The order and item are locked `FOR UPDATE` inside a transaction;
 *              only `pending` orders and items with personalization qualify.
 *              `accepted` keeps the line's current extra charge (which may be
 *              `0`). `rejected` resets `extra_charges` to `0` so a rejected
 *              personalization is never charged. Saving a positive extra charge
 *              through the extra-charge route accepts the line automatically,
 *              and saving `0` there returns it to `pending`. The whole order is
 *              recalculated with the shared helper after the write, and an
 *              `UPDATE`/`ORDER` audit entry is written after commit.
 *
 * @body {string} status - `"accepted"` or `"rejected"`
 *
 * @returns {Promise<NextResponse>} `no-store` JSON with `ok`, the item's
 *          `{ id, extraCharges, personalizationStatus }` and the recalculated
 *          order summary/invoice.
 *
 * @throws {400} Validation error - invalid ids or status
 * @throws {401/403} Manager session required
 * @throws {404} `NOT_FOUND` / `ITEM_NOT_FOUND`
 * @throws {409} `ORDER_NOT_PENDING` / `ITEM_NOT_PERSONALIZED`
 * @throws {500} `SERVER_ERROR` - database failure
 */
export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ orderId: string; itemId: string }> },
) {
  const guard = await requireManager({
    label:
      "PATCH /api/manager/orders/[orderId]/items/[itemId]/personalization-status",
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
  const parsed = orderItemPersonalizationStatusSchema.safeParse(body);
  if (!parsed.success) {
    return invalidInput(parsed.error.flatten().fieldErrors);
  }

  const status = parsed.data.status;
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
        `SELECT id, personalization_data, extra_charges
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

      if (!normalizePersonalizationData(item.personalization_data)) {
        await conn.rollback();
        return apiError(
          409,
          "ITEM_NOT_PERSONALIZED",
          "Personalization status applies only to personalized items",
        );
      }

      const currentExtra = Number(item.extra_charges ?? 0);
      const nextExtra =
        status === "rejected"
          ? 0
          : Number(
              (Number.isFinite(currentExtra) ? currentExtra : 0).toFixed(2),
            );
      const now = getCurrentDateTime();

      await conn.query(
        `UPDATE order_items
            SET extra_charges = ?, personalization_status = ?, updated_at = ?
          WHERE id = ? AND order_id = ?`,
        [nextExtra, status, now, item.id, order.id],
      );

      const summary = await recalculateOrderTotals(conn, order, now);
      await conn.commit();

      await logOrderUpdate(
        pool,
        guard.session.user.id ?? null,
        order,
        `Set personalization status of order ${order.order_number} item ${item.id} to ${status}`,
        {
          itemId: item.id,
          personalizationStatus: status,
          extraCharge: nextExtra,
          itemsSubTotal: summary.itemsSubTotal,
          totalBeforeFee: summary.totalBeforeFee,
          grandTotalFeeIncluded: summary.grandTotalFeeIncluded,
        },
      );

      return noStore({
        ok: true,
        item: {
          id: item.id,
          extraCharges: nextExtra,
          personalizationStatus: status,
        },
        order: summary,
      });
    } catch (err) {
      await conn.rollback();
      throw err;
    }
  } catch (err) {
    console.error("[MANAGER ORDER ITEM PERSONALIZATION STATUS - PATCH]", err);
    return apiError(
      500,
      "SERVER_ERROR",
      "Could not update personalization status",
    );
  } finally {
    conn.release();
  }
}
