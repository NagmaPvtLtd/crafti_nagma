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
 * Statuses where a paid order can still be requested for cancellation. The
 * shopper can cancel an unpaid active order directly; once paid, cancellation
 * becomes a request the studio must approve. Kept in lifecycle order.
 */
export const CANCEL_REQUEST_ORDER_STATUSES = [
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
export const FINISHED_ORDER_STATUSES = [
  "delivered",
  "cancelled",
  "rejected",
] as const;

export type ActiveOrderStatus = (typeof ACTIVE_ORDER_STATUSES)[number];
export type FinishedOrderStatus = (typeof FINISHED_ORDER_STATUSES)[number];
export type OrderLifecycleStatus = ActiveOrderStatus | FinishedOrderStatus;

/** SQL fragment for "order still in flight". Keep in sync with the lists above. */
export const ACTIVE_ORDER_SQL = `o.order_status NOT IN ('delivered', 'cancelled', 'rejected')`;

import type { StaticImageData } from "next/image";

import pendingImage from "../../assets/images/order_lifecycle/1pending.png";
import acceptedImage from "../../assets/images/order_lifecycle/2accepted.png";
import craftingImage from "../../assets/images/order_lifecycle/3crafting_in_progress.png";
import delayImage from "../../assets/images/order_lifecycle/4slight_delay.png";
import almostDoneImage from "../../assets/images/order_lifecycle/5almost_done.png";
import shippedImage from "../../assets/images/order_lifecycle/6shipped.png";
import deliveredImage from "../../assets/images/order_lifecycle/7delivered.png";
import cancelledImage from "../../assets/images/order_lifecycle/8cancelled.png";
import type { OrderStatus } from "../../types/Order/Order.types";

/**
 * Tailwind text colour for one order status on an order card.
 *
 * Shared by the shopper and the manager order pages, so the same status always
 * reads the same colour in both places. Pending stays amber, the working run is
 * blue, the happy end is green, a delay is stone and a cancellation or rejection
 * is red.
 */
export const ORDER_STATUS_TEXT_STYLES: Record<OrderStatus, string> = {
  pending: "text-amber-600",
  accepted: "text-green-600",
  crafting_in_progress: "text-blue-600",
  slight_delay: "text-stone-500",
  almost_done: "text-blue-600",
  shipped: "text-blue-600",
  delivered: "text-green-600",
  cancelled: "text-red-600",
  rejected: "text-red-600",
};

/**
 * One status, its place in the lifecycle and its picture.
 *
 * `step` follows the photo name (`1pending`, `2accepted`, …), so the array
 * order and the file names always agree. `delivered` ends the run. `cancelled`
 * (shopper side) and `rejected` (manager side) are the side exits — both use
 * the last number because their shared photo is `8cancelled.png`.
 */
export type OrderStatusInfo = {
  status: OrderLifecycleStatus;
  step: number;
  image: StaticImageData;
};

/** Every status with its lifecycle picture, in lifecycle order. */
export const ORDER_STATUSES: readonly OrderStatusInfo[] = [
  { status: "pending", step: 1, image: pendingImage },
  { status: "accepted", step: 2, image: acceptedImage },
  { status: "crafting_in_progress", step: 3, image: craftingImage },
  { status: "slight_delay", step: 4, image: delayImage },
  { status: "almost_done", step: 5, image: almostDoneImage },
  { status: "shipped", step: 6, image: shippedImage },
  { status: "delivered", step: 7, image: deliveredImage },
  { status: "cancelled", step: 8, image: cancelledImage },
  { status: "rejected", step: 8, image: cancelledImage },
];

/** The picture for one status, looked up in `ORDER_STATUSES`. */
export function orderStatusImage(
  status: OrderLifecycleStatus,
): StaticImageData {
  const found = ORDER_STATUSES.find((info) => info.status === status);
  // Every OrderLifecycleStatus is in the array, so this always finds a row.
  return found?.image ?? cancelledImage;
}
