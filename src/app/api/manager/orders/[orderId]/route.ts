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
import type {
  OrderStatus,
  PaymentStatus,
} from "../../../../../types/Order/Order.types";
import { CANCEL_REQUEST_ORDER_STATUSES } from "../../../../../utils/Order/orderStatus.util";
import {
  getOrderStatusChangeRuleViolation,
  type OrderStatusChangeRuleCode,
} from "../../../../../utils/Order/orderStatusRules.util";

/**
 * Manager order status rules: read
 * `src/assets/docs/Project_Based/README_MANAGER_ORDERS.md` before editing this
 * route. Keep the shared rules util, this route, the picker and that document in
 * sync.
 */
interface OrderRow extends RowDataPacket {
  id: string;
  order_number: string;
  order_status: OrderStatus;
  payment_status: PaymentStatus;
  shipped_at: string | null;
  delivered_at: string | null;
  cancelled_at: string | null;
}

/**
 * AI INSTRUCTION: Read the documentation before changing these status rule
 * messages or the rules behind them. Check
 * src/assets/docs/Project_Based/README_MANAGER_ORDERS.md (and any related docs)
 * and make sure it is up to date. If the documentation is outdated, or the API
 * does something else, update the documentation as well, so the API and the
 * documentation stay in sync. Apply the same process for any future rule.
 */
const STATUS_RULE_MESSAGES: Record<OrderStatusChangeRuleCode, string> = {
  PAID_ORDER_CANNOT_BE_PENDING:
    "A paid order cannot be moved back to pending",
};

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
 *              in `audit_logs`; an audit failure is swallowed. A move to
 *              `cancelled` also answers the shopper's open cancellation
 *              request: every `pending` row in `order_cancel_requests` for this
 *              order becomes `approved` with `decided_by` and `decided_at`, so
 *              a closed order never shows a stale "waiting for the studio"
 *              note. A paid order cannot move back to `pending`; the shared
 *              status rules return 409 `PAID_ORDER_CANNOT_BE_PENDING`.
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
 * @throws {409} `PAID_ORDER_CANNOT_BE_PENDING` - The order is paid and the new
 *               status is `pending`
 * @throws {500} Database failure while reading or updating `orders`
 *
 * @description Workflow:
 *   1. Run `requireManager()`
 *   2. Validate the order id and the body status
 *   3. Read the order; 404 when missing
 *   4. Return early when the status is already the same
 *   5. Check the shared status-change rules; a paid order cannot move back to
 *      `pending` (409 `PAID_ORDER_CANNOT_BE_PENDING`)
 *   6. Fill the milestone timestamps that this move starts
 *   7. Update the row with `updated_at`
 *   8. Approve the open `order_cancel_requests` rows when the new status is
 *      `cancelled`
 *   9. Write the audit entry
 *   10. Return the new status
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
      `SELECT id, order_number, order_status, payment_status,
              shipped_at, delivered_at, cancelled_at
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

    const ruleViolation = getOrderStatusChangeRuleViolation(
      { paymentStatus: order.payment_status },
      nextStatus,
    );
    if (ruleViolation) {
      return apiError(409, ruleViolation, STATUS_RULE_MESSAGES[ruleViolation]);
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

    await p.query(
      `UPDATE orders
       SET order_status = ?, shipped_at = ?, delivered_at = ?, cancelled_at = ?,
           updated_at = ?
       WHERE id = ?`,
      [nextStatus, shippedAt, deliveredAt, cancelledAt, now, orderId],
    );

    /* A direct cancellation answers the open request too, so the shopper stops
       seeing "waiting for the studio" on a closed order. Moving the order to
       any other non-requestable status (delivered, pending, ...) closes an
       open request as rejected, since the order can no longer be cancelled. */
    const requestable = (
      CANCEL_REQUEST_ORDER_STATUSES as readonly OrderStatus[]
    ).includes(nextStatus);

    if (nextStatus === "cancelled") {
      await p.query(
        `UPDATE order_cancel_requests
            SET status = 'approved', decided_by = ?, decided_at = ?, updated_at = ?
          WHERE order_id = ? AND status = 'pending'`,
        [guard.session.user.id ?? null, now, now, order.id],
      );
    } else if (!requestable) {
      await p.query(
        `UPDATE order_cancel_requests
            SET status = 'rejected', decided_by = ?, decided_at = ?, updated_at = ?
          WHERE order_id = ? AND status = 'pending'`,
        [guard.session.user.id ?? null, now, now, order.id],
      );
    }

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
