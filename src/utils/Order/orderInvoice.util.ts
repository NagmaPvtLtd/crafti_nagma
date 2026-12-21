/**
 * orderInvoice.util.ts
 *
 * Money helpers shared by the order routes.
 */

/** Razorpay takes 2% of the goods subtotal. */
export const RAZORPAY_FEE_RATE = 0.02;

/** GST on the Razorpay fee is 18%. */
export const RAZORPAY_FEE_GST_RATE = 0.18;

/**
 * The Razorpay fee on an order, GST included.
 *
 * @param {number} base - The goods subtotal, before delivery and discount
 * @returns {number} `2% of base`, plus `18%` GST on that fee, rounded to 2 decimals
 *
 * @description The shopper pays the goods amount plus this fee. A base of
 *              ₹10,000 gives ₹200 fee, ₹36 GST and a ₹236 total deduction.
 */
export function calculateRazorpayFee(base: number): number {
  const safeBase = Number.isFinite(base) && base > 0 ? base : 0;
  const fee = safeBase * RAZORPAY_FEE_RATE;
  const feeWithGst = fee * (1 + RAZORPAY_FEE_GST_RATE);
  return Number(feeWithGst.toFixed(2));
}
