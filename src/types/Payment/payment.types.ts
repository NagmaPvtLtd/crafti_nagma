/**
 * Types for the admin payments (transactions) page.
 */

import type { DiscountAppliesTo } from "../Discount/discount.types";
import type { OrderStatus, PaymentStatus } from "../Order/Order.types";

/** Every value `payments.status` accepts, in enum order. */
export type PaymentGatewayStatus =
  | "created"
  | "authorized"
  | "captured"
  | "failed"
  | "refunded";

/** The status filter values the admin list accepts. */
export type AdminPaymentStatusFilter =
  | "all"
  | "captured"
  | "refunded"
  | "failed"
  | "pending"
  | "captured_refunded";

/** One ordered line inside the payment invoice dialog. */
export type AdminPaymentItem = {
  id: string;
  productName: string;
  variantName: string | null;
  sku: string;
  price: number;
  quantity: number;
  total: number;
};

/** Who paid, preferring the live account and falling back to the order snapshot. */
export type AdminPaymentBuyer = {
  name: string;
  email: string | null;
  phone: string | null;
};

/** The shipping address stored on the order. */
export type AdminPaymentShipping = {
  name: string;
  phone: string;
  addressLine1: string;
  addressLine2: string;
  landmark: string;
  city: string;
  state: string;
  postalCode: string;
  country: string;
};

/** One payment row joined to its order, buyer, invoice and items. */
export type AdminPaymentRow = {
  id: string;
  orderId: string;
  orderNumber: string;
  /** True when the order has an issued invoice row. */
  hasInvoice: boolean;
  orderStatus: OrderStatus;
  orderPaymentStatus: PaymentStatus;
  buyer: AdminPaymentBuyer;
  gateway: string;
  gatewayOrderId: string | null;
  gatewayPaymentId: string | null;
  amount: number;
  currency: string;
  status: PaymentGatewayStatus;
  method: string | null;
  failureReason: string | null;
  paidAt: string | null;
  createdAt: string;
  updatedAt: string | null;
  invoice: {
    itemsSubTotal: number;
    deliveryCharges: number;
    discount: number;
    /** Sum of each line's one-time personalization extra charge. */
    extraCharges: number;
    razorpayFee: number;
    totalBeforeFee: number;
    grandTotalFeeIncluded: number;
    discountCode: string | null;
    discountAppliesTo: DiscountAppliesTo | null;
    discountAmount: number;
  };
  shipping: AdminPaymentShipping;
  items: AdminPaymentItem[];
};

/** Whole-table money totals, independent of the current search and filter. */
export type AdminPaymentsSummary = {
  capturedCount: number;
  capturedAmount: number;
  refundedCount: number;
  refundedAmount: number;
  netEarned: number;
  pendingCount: number;
  failedCount: number;
};

/** `GET /api/admin/payments` — the transactions page payload. */
export type AdminPaymentsListResponse = {
  ok: true;
  generatedAt: string;
  query: {
    search: string;
    status: AdminPaymentStatusFilter;
    page: number;
    limit: number;
  };
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
  summary: AdminPaymentsSummary;
  payments: AdminPaymentRow[];
};
