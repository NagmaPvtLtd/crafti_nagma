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
import { orderItemExtraChargeSchema } from "../../../../../../../../utils/zod/order/orderItemExtraCharge.zod";

interface ItemRow extends RowDataPacket {
  id: string;
  personalization_data: unknown;
  extra_charges: number | string;
}

/* -------------------------------------------------------------------------- */
/*  PATCH /api/manager/orders/[orderId]/items/[itemId]/extra-charge           */
/* -------------------------------------------------------------------------- */

/**
 * Sets the one-time extra personalization charge on a pending order line.
 *
 * @async
 * @function PATCH
 * @description Manager-only edit of a pending order line that carries
 *              personalization. The order and item are locked `FOR UPDATE`
 *              inside a transaction; only `pending` orders are editable and
 *              only items with `personalization_data` qualify. The charge is a
 *              flat, one-time amount per line (never multiplied by quantity),
 *              from ₹0 to ₹1,00,000 with at most 2 decimals. An amount above `0`
 *              marks the line's personalization `accepted`; `0` removes the
 *              charge and returns it to `pending`.
 *              After writing `order_items.extra_charges`, the whole order is
 *              recalculated with the shared helper: extra charges are added to
 *              `total_before_fee` and the Razorpay fee is recalculated on that
 *              pre-fee total. An `UPDATE`/`ORDER` audit entry is written after
 *              commit and never fails the response.
 *
 * @body {number} extraCharge - One-time charge in rupees (0–100000, up to 2 decimals)
 *
 * @returns {Promise<NextResponse>} `no-store` JSON with `ok`, the item's
 *          `{ id, extraCharges, personalizationStatus }` and the recalculated
 *          order summary/invoice.
 *
 * @throws {400} Validation error - invalid ids or amount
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
    label: "PATCH /api/manager/orders/[orderId]/items/[itemId]/extra-charge",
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
  const parsed = orderItemExtraChargeSchema.safeParse(body);
  if (!parsed.success) {
    return invalidInput(parsed.error.flatten().fieldErrors);
  }

  const extraCharge = Number(parsed.data.extraCharge.toFixed(2));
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
          "Extra charges apply only to personalized items",
        );
      }

      const now = getCurrentDateTime();
      const nextStatus = extraCharge > 0 ? "accepted" : "pending";

      await conn.query(
        `UPDATE order_items
            SET extra_charges = ?, personalization_status = ?, updated_at = ?
          WHERE id = ? AND order_id = ?`,
        [extraCharge, nextStatus, now, item.id, order.id],
      );

      const summary = await recalculateOrderTotals(conn, order, now);
      await conn.commit();

      await logOrderUpdate(
        pool,
        guard.session.user.id ?? null,
        order,
        `Set extra personalization charge of order ${order.order_number} item ${item.id} to ${extraCharge}`,
        {
          itemId: item.id,
          extraCharge,
          personalizationStatus: nextStatus,
          itemsSubTotal: summary.itemsSubTotal,
          totalBeforeFee: summary.totalBeforeFee,
          grandTotalFeeIncluded: summary.grandTotalFeeIncluded,
        },
      );

      return noStore({
        ok: true,
        item: {
          id: item.id,
          extraCharges: extraCharge,
          personalizationStatus: nextStatus,
        },
        order: summary,
      });
    } catch (err) {
      await conn.rollback();
      throw err;
    }
  } catch (err) {
    console.error("[MANAGER ORDER ITEM EXTRA CHARGE - PATCH]", err);
    return apiError(500, "SERVER_ERROR", "Could not update the extra charge");
  } finally {
    conn.release();
  }
}
