import type {
  OrderStatus,
  PaymentStatus,
} from "../../types/Order/Order.types";

/**
 * Rule codes for manager order-status changes.
 *
 * Keep this list, the API route, the manager picker and
 * `src/assets/docs/Project_Based/README_MANAGER_ORDERS.md` in sync.
 */
export type OrderStatusChangeRuleCode =
  | "PAID_ORDER_CANNOT_BE_PENDING"
  | "UNPAID_ORDER_STATUS_RESTRICTED"
  | "SHOPPER_CANCELLED_ORDER_LOCKED"
  | "MANAGER_CANNOT_SET_CANCELLED";

/** The only statuses a manager may pick while an order is still unpaid. */
export const UNPAID_MANAGER_STATUSES: readonly OrderStatus[] = [
  "pending",
  "accepted",
  "rejected",
];

/**
 * The order fields the status-change rules read.
 */
export type OrderStatusChangeContext = {
  orderStatus: OrderStatus;
  paymentStatus: PaymentStatus;
};

/**
 * Returns the first rule that blocks a status change, or `null` when allowed.
 *
 * Current rules:
 * - A shopper-cancelled order is locked and cannot be changed by a manager.
 * - Managers cannot set `cancelled`; a manager-side cancellation is `rejected`.
 * - A paid order cannot move back to `pending`.
 * - An unpaid order can only move between `pending`, `accepted` and `rejected`;
 *   later fulfilment statuses require a paid order.
 */
export function getOrderStatusChangeRuleViolation(
  order: OrderStatusChangeContext,
  nextStatus: OrderStatus,
): OrderStatusChangeRuleCode | null {
  if (order.orderStatus === "cancelled") {
    return "SHOPPER_CANCELLED_ORDER_LOCKED";
  }

  if (nextStatus === "cancelled") {
    return "MANAGER_CANNOT_SET_CANCELLED";
  }

  if (order.paymentStatus === "paid" && nextStatus === "pending") {
    return "PAID_ORDER_CANNOT_BE_PENDING";
  }

  if (
    order.paymentStatus !== "paid" &&
    !UNPAID_MANAGER_STATUSES.includes(nextStatus)
  ) {
    return "UNPAID_ORDER_STATUS_RESTRICTED";
  }

  return null;
}
