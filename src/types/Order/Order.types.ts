/**
 * Order.types.ts
 *
 * Shapes shared by the order routes and the customer order list.
 */

import type { CheckoutProfileField } from "../../utils/Profile/profileCheckout.util";

/** `orders.order_status` — every value the ENUM allows. */
export type OrderStatus =
  | "pending"
  | "accepted"
  | "crafting_in_progress"
  | "slight_delay"
  | "almost_done"
  | "shipped"
  | "delivered"
  | "cancelled";

export type PaymentStatus = "pending" | "paid" | "failed" | "refunded";

/**
 * Whether the ordered version can still be opened today.
 *
 * `deleted` means the product or variant row is gone; `unavailable` means it
 * still exists but is switched off. Both fall back to the order snapshot.
 */
export type OrderItemState = "available" | "unavailable" | "deleted";

/** One ordered line, live where possible and snapshot otherwise. */
export type OrderItemView = {
  id: string;
  productId: string | null;
  variantId: string | null;
  /** Live product name when the product exists, else the order snapshot. */
  productName: string;
  /** Live variant name when the variant exists, else the order snapshot. */
  variantName: string | null;
  /** SKU as it was ordered. */
  sku: string;
  imageUrl: string | null;
  /** Public product page with this version preselected, or `null` when the
   *  piece is gone or switched off. */
  href: string | null;
  /** Price paid per piece, from the order snapshot. */
  price: number;
  quantity: number;
  /** `price × quantity`, from the order snapshot. */
  total: number;
  state: OrderItemState;
  /** Shopper-facing reason when `state` is not `available`. */
  reason: string | null;
};

/** `order_cancel_requests.status` — every value the ENUM allows. */
export type OrderCancelRequestStatus = "pending" | "approved" | "rejected";

/**
 * The shopper's ask to cancel an order the studio already accepted.
 *
 * `pending` waits for a manager; `approved` cancelled the order; `rejected`
 * kept the order, and the shopper may not ask again for it.
 */
export type OrderCancelRequestView = {
  id: string;
  status: OrderCancelRequestStatus;
  /** What the shopper wrote, or `null` when they left it empty. */
  reason: string | null;
  requestedAt: string;
  decidedAt: string | null;
};

/** The delivery address the order was placed with. */
export type OrderShipping = {
  name: string;
  phone: string;
  email: string;
  addressLine1: string;
  addressLine2: string;
  landmark: string;
  city: string;
  state: string;
  postalCode: string;
  country: string;
};

/**
 * The money breakdown of an order.
 *
 * `itemsSubTotal` is goods only. `totalBeforeFee` is
 * `itemsSubTotal + deliveryCharges - discount`. `razorpayFee` is charged on
 * `itemsSubTotal`, GST included. `grandTotalFeeIncluded` is what the shopper
 * pays.
 */
export type OrderInvoice = {
  itemsSubTotal: number;
  deliveryCharges: number;
  discount: number;
  razorpayFee: number;
  totalBeforeFee: number;
  grandTotalFeeIncluded: number;
};

/** One order with its lines, newest first. */
export type OrderView = {
  id: string;
  orderNumber: string;
  placedAt: string;
  orderStatus: OrderStatus;
  paymentStatus: PaymentStatus;
  /** When the captured payment was completed, or `null` for an unpaid order. */
  paidAt: string | null;
  /** Manager-only: Razorpay payment `raw_response` JSON, when a payment exists. */
  rawResponse?: string | null;
  /** TRUE when a cancelled paid order is waiting for a manual refund. */
  orderRefunded: boolean;
  /** Shopper's saved refund UPI ID, or empty string when none is saved. */
  upiId: string;
  itemsSubTotal: number;
  totalBeforeFee: number;
  grandTotalFeeIncluded: number;
  /** The full money breakdown of the order. */
  invoice: OrderInvoice;
  /** Number of lines. */
  itemCount: number;
  /** Number of pieces. */
  quantity: number;
  items: OrderItemView[];
  shipping: OrderShipping;
  /** The newest cancellation request for this order, or `null` when the
   *  shopper never asked. */
  cancelRequest: OrderCancelRequestView | null;
  /* TODO(invoice): true only when this order has an issued invoice row.
     No invoices table exists yet — see
     src/assets/TODO/Brainstorming/smart-invoice-storage-saving-idea.md.
     When it lands, fill this in src/utils/Order/orders.util.ts and the
     orders page will enable its Download Invoice button from it. */
  hasInvoice?: boolean;
};

/** `GET /api/user/orders` — every order of the signed-in shopper. */
export type OrdersResponse = {
  ok: true;
  orders: OrderView[];
};

/** `POST /api/user/checkout/razorpay-fee` — the fee shown in the cart summary. */
export type RazorpayFeeResponse = {
  ok: true;
  /** Goods subtotal that was sent, rounded to 2 decimals. */
  subtotal: number;
  /** 2% of `itemsSubTotal` plus 18% GST on that fee. */
  razorpay_fee: number;
};

/** `POST /api/user/orders` — a placed order. */
export type PlaceOrderResponse = {
  ok: true;
  orderId: string;
  orderNumber: string;
  /** Lines plus delivery plus the Razorpay fee, in rupees. */
  grandTotalFeeIncluded: number;
};

/** `POST /api/user/orders/[orderId]/pay` — a Razorpay order ready for checkout. */
export type InitiatePaymentResponse = {
  ok: true;
  paymentId: string;
  razorpayOrderId: string;
  /** Amount in paise. */
  amount: number;
  currency: string;
  keyId: string;
  orderNumber: string;
  customer: {
    name: string;
    email: string;
    contact: string;
  };
};

/** `POST /api/user/orders/[orderId]/verify` — payment confirmed and order paid. */
export type VerifyPaymentResponse = {
  ok: true;
  paymentStatus: PaymentStatus;
  orderStatus: OrderStatus;
};

/** `POST /api/user/orders` — 409 while the profile is still missing fields. */
export type ProfileIncompleteResponse = {
  error: string;
  code: "PROFILE_INCOMPLETE";
  missing: CheckoutProfileField[];
};

/** `POST /api/user/checkout/profile` — saved, with what is still empty. */
export type CheckoutProfileResponse = {
  ok: true;
  missing: CheckoutProfileField[];
};
