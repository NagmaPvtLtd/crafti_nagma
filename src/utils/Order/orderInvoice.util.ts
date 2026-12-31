import {
  BASIS_POINTS_SCALE,
  RAZORPAY_FEE_BPS,
  RAZORPAY_GST_BPS,
} from "../Discount/discount.constants";
import {
  calculateRazorpayFeePaise,
  parseDecimalToPaise,
  paiseToRupees,
} from "../Discount/money.util";

export const RAZORPAY_FEE_RATE = RAZORPAY_FEE_BPS / BASIS_POINTS_SCALE;

export const RAZORPAY_FEE_GST_RATE = RAZORPAY_GST_BPS / BASIS_POINTS_SCALE;

export function calculateRazorpayFee(base: number): number {
  const basePaise = parseDecimalToPaise(
    typeof base === "number" && Number.isFinite(base) && base > 0 ? base : 0,
  );
  return paiseToRupees(calculateRazorpayFeePaise(basePaise));
}
