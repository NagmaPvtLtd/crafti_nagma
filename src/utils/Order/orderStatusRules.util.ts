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
export type OrderStatusChangeRuleCode = "PAID_ORDER_CANNOT_BE_PENDING";

/**
 * The order fields the status-change rules read.
 */
export type OrderStatusChangeContext = {
  paymentStatus: PaymentStatus;
};

/**
 * Returns the first rule that blocks a status change, or `null` when allowed.
 *
 * Current rule: a paid order cannot move back to `pending`.
 */
export function getOrderStatusChangeRuleViolation(
  order: OrderStatusChangeContext,
  nextStatus: OrderStatus,
): OrderStatusChangeRuleCode | null {
  if (order.paymentStatus === "paid" && nextStatus === "pending") {
    return "PAID_ORDER_CANNOT_BE_PENDING";
  }

  return null;
}
