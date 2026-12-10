import { NextRequest } from "next/server";
import type { RowDataPacket } from "mysql2/promise";

import { getPool } from "../../../../../lib/Database/main.db";
import { requireManager } from "../../../../../utils/Auth/Auth.requireRole.util";
import { auditLog } from "../../../../../services/AuditLog.service";
import { getCurrentDateTime } from "../../../../../utils/ValueFetcher/getDateTime.util";
import {
  apiError,
  invalidInput,
  noStore,
} from "../../../../../utils/Api/apiResponse.util";
import type { OrderStatus } from "../../../../../types/Order/Order.types";

interface OrderRow extends RowDataPacket {
  id: string;
  order_number: string;
  order_status: OrderStatus;
  shipped_at: string | null;
  delivered_at: string | null;
  cancelled_at: string | null;
}

/** Every value `orders.order_status` allows, in lifecycle order. */
const ORDER_STATUS_VALUES: readonly OrderStatus[] = [
  "pending",
  "accepted",
  "crafting_in_progress",
  "slight_delay",
  "almost_done",
  "shipped",
  "delivered",
  "cancelled",
];

function isOrderStatus(value: unknown): value is OrderStatus {
  return (
    typeof value === "string" &&
    (ORDER_STATUS_VALUES as readonly string[]).includes(value)
  );
}

/**
 * Moves one order to another status.
 *
 * @async
 * @function PATCH
 * @description Replaces `orders.order_status` behind the manager guard. It also
 *              fills the milestone timestamps: the first move to `shipped` sets
 *              `shipped_at`, the first move to `delivered` sets `delivered_at`,
 *              and a move to `cancelled` sets `cancelled_at`. Earlier milestones
 *              are never cleared, so the history stays. Writes `updated_at` with
 *              `getCurrentDateTime` and records an `ORDER_STATUS_CHANGED` entry
 *              in `audit_logs`; an audit failure is swallowed.
 *
 * @param {NextRequest} req - The request with a JSON body
 * @param {Object} context - Next.js route context
 * @param {Promise<{ orderId: string }>} context.params - Route parameters
 *
 * @body {string} orderStatus - New status; one of the eight order statuses
 *
 * @returns {Promise<NextResponse>} `{ ok: true, order: { id, orderNumber,
 *          orderStatus } }` with `Cache-Control: no-store`
 *
 * @throws {400} Validation failed - body is not JSON, `orderStatus` is missing or
 *               outside the enum, or `orderId` is outside 10-40 characters
 * @throws {401} Unauthorized - No session
 * @throws {403} Forbidden - Role below manager
 * @throws {404} Order not found
 * @throws {500} Database failure while reading or updating `orders`
 *
 * @description Workflow:
 *   1. Run `requireManager()`
 *   2. Validate the order id and the body status
 *   3. Read the order; 404 when missing
 *   4. Return early when the status is already the same
 *   5. Fill the milestone timestamps that this move starts
 *   6. Update the row with `updated_at`
 *   7. Write the audit entry
 *   8. Return the new status
 */
export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ orderId: string }> },
) {
  const guard = await requireManager({
    label: "PATCH /api/manager/orders/[orderId]",
    forbiddenMessage: "Only staff can change an order status",
  });
  if (!guard.ok) return guard.response;

  const { orderId: rawOrderId } = await context.params;
  const orderId = rawOrderId.trim();

  if (orderId.length < 10 || orderId.length > 40) {
    return invalidInput({ orderId: ["A valid order id is required"] });
  }

  const body = await req.json().catch(() => null);
  const nextStatus = (body as { orderStatus?: unknown } | null)?.orderStatus;

  if (!isOrderStatus(nextStatus)) {
    return invalidInput({
      orderStatus: ["Send one of the order statuses"],
    });
  }

  try {
    const p = await getPool();

    const [rows] = await p.query<OrderRow[]>(
      `SELECT id, order_number, order_status, shipped_at, delivered_at, cancelled_at
       FROM orders
       WHERE id = ?
       LIMIT 1`,
      [orderId],
    );
    const order = rows[0];

    if (!order) {
      return apiError(404, "NOT_FOUND", "Order not found");
    }

    if (order.order_status === nextStatus) {
      return noStore({
        ok: true,
        order: {
          id: order.id,
          orderNumber: order.order_number,
          orderStatus: order.order_status,
        },
      });
    }

    const now = getCurrentDateTime();

    /* First arrival only: going back and forth must not move the milestone. */
    const shippedAt =
      nextStatus === "shipped" && !order.shipped_at ? now : order.shipped_at;
    const deliveredAt =
      nextStatus === "delivered" && !order.delivered_at
        ? now
        : order.delivered_at;
    const cancelledAt =
      nextStatus === "cancelled" && !order.cancelled_at
        ? now
        : order.cancelled_at;

    await p.execute(
      `UPDATE orders
       SET order_status = ?, shipped_at = ?, delivered_at = ?, cancelled_at = ?,
           updated_at = ?
       WHERE id = ?`,
      [nextStatus, shippedAt, deliveredAt, cancelledAt, now, orderId],
    );

    await auditLog.log(p, {
      userId: guard.session.user.id ?? null,
      action: "ORDER_STATUS_CHANGED",
      entityType: "ORDER",
      entityId: order.id,
      description: `Changed status of order ${order.order_number} from ${order.order_status} to ${nextStatus}`,
      metadata: {
        from: order.order_status,
        to: nextStatus,
        orderNumber: order.order_number,
      },
    });

    return noStore({
      ok: true,
      order: {
        id: order.id,
        orderNumber: order.order_number,
        orderStatus: nextStatus,
      },
    });
  } catch (err) {
    console.error("[MANAGER ORDER STATUS - PATCH]", err);
    return apiError(500, "SERVER_ERROR", "Could not change the order status");
  }
}
