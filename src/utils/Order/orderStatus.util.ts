/**
 * Orders that still need action. A product or variant referenced by one of
 * these cannot be hard-deleted, because the customer is still waiting on it.
 */
export const ACTIVE_ORDER_STATUSES = [
  "pending",
  "accepted",
  "crafting_in_progress",
  "slight_delay",
  "almost_done",
  "shipped",
] as const;

/**
 * Orders that will never need another fulfilment step. Their line items are
 * finished history, so the product/variant link may be cleared safely.
 */
export const FINISHED_ORDER_STATUSES = ["delivered", "cancelled"] as const;

export type ActiveOrderStatus = (typeof ACTIVE_ORDER_STATUSES)[number];
export type FinishedOrderStatus = (typeof FINISHED_ORDER_STATUSES)[number];
export type OrderLifecycleStatus = ActiveOrderStatus | FinishedOrderStatus;

/** SQL fragment for "order still in flight". Keep in sync with the lists above. */
export const ACTIVE_ORDER_SQL = `o.order_status NOT IN ('delivered', 'cancelled')`;
