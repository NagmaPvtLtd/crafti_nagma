import type { DiscountAppliesTo } from "../../types/Discount/discount.types";

/**
 * invoiceBreakdown.util.ts
 *
 * One shared breakdown for every invoice surface: the shopper's invoice dialog,
 * the admin payments dialog and the PDF Order Summary. The affected charge line
 * shows its original struck through and its net value (or Free), while the
 * discount line always carries the coupon code and the full deduction.
 */

export type InvoiceBreakdownInput = {
  itemsSubTotal: number;
  deliveryCharges: number;
  discount: number;
  extraCharges: number;
  razorpayFee: number;
  grandTotalFeeIncluded: number;
  /** Coupon code from the order's discount redemption, when one was used. */
  discountCode?: string | null;
  /** Component the coupon was applied to, when one was used. */
  discountAppliesTo?: DiscountAppliesTo | null;
  /** Coupon deduction in rupees, when one was used. */
  discountAmount?: number;
};

export type InvoiceComponentLine = {
  /** Charge before the coupon, printed struck through when it differs from net. */
  gross: number;
  /** Charge after the coupon, printed as the line amount. */
  net: number;
};

export type InvoiceBreakdown = {
  subtotal: number;
  delivery: InvoiceComponentLine;
  /** The coupon deduction shown on its own Discount line, whatever it targets. */
  discount: { amount: number; couponCode: string | null };
  extraCharges: number;
  fee: InvoiceComponentLine;
  total: number;
};

function money(value: number): number {
  const safe = Number.isFinite(value) ? value : 0;
  return Math.round((safe + Number.EPSILON) * 100) / 100;
}

/**
 * Splits an order's stored money fields into display rows.
 *
 * Stored shapes:
 * - `deliveryCharges` is always the gross delivery fee.
 * - `discount` is the goods discount plus any delivery discount (fee coupons
 *   are not stored there).
 * - `razorpayFee` is the net fee after a fee coupon.
 *
 * Old snapshots have no coupon fields, so they fall back to the stored amounts
 * with a generic discount row.
 */
export function resolveInvoiceBreakdown(
  input: InvoiceBreakdownInput,
): InvoiceBreakdown {
  const couponAmount = money(Math.max(0, input.discountAmount ?? 0));
  const rawCode = input.discountCode?.trim() ?? "";
  const couponCode = rawCode ? rawCode : null;
  const appliesTo = couponAmount > 0 ? (input.discountAppliesTo ?? null) : null;

  const subtotal = money(input.itemsSubTotal);
  const deliveryGross = money(Math.max(0, input.deliveryCharges));
  const storedDiscount = money(Math.max(0, input.discount));
  const storedFeeNet = money(Math.max(0, input.razorpayFee));
  const extraCharges = money(Math.max(0, input.extraCharges));
  const total = money(input.grandTotalFeeIncluded);

  let deliveryNet = deliveryGross;
  let feeGross = storedFeeNet;
  const feeNet = storedFeeNet;
  /* The coupon's own deduction is what the Discount line shows; older orders
     without coupon metadata fall back to the stored discount column. */
  const discountAmount = couponAmount > 0 ? couponAmount : storedDiscount;

  if (appliesTo === "delivery_fee") {
    deliveryNet = money(Math.max(0, deliveryGross - couponAmount));
  } else if (appliesTo === "razorpay_fee") {
    feeGross = money(feeNet + couponAmount);
  }

  return {
    subtotal,
    delivery: { gross: deliveryGross, net: deliveryNet },
    discount: { amount: discountAmount, couponCode },
    extraCharges,
    fee: { gross: feeGross, net: feeNet },
    total,
  };
}
