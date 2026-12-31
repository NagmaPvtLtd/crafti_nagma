import type {
  DiscountAppliesTo,
  DiscountAuditAction,
  DiscountValueType,
  PricingBreakdown,
  RedemptionStatus,
} from "../../types/Discount/discount.types";

export const PAISE_PER_RUPEE = 100;
export const BASIS_POINTS_SCALE = 10000;

export const RAZORPAY_FEE_BPS = 200;
export const RAZORPAY_GST_BPS = 1800;
export const RAZORPAY_TOTAL_FEE_BPS = 236;

export const DISCOUNT_APPLIES_TO_VALUES = [
  "items_subtotal",
  "delivery_fee",
  "razorpay_fee",
] as const satisfies readonly DiscountAppliesTo[];

export const DISCOUNT_VALUE_TYPES = [
  "flat",
  "percent",
] as const satisfies readonly DiscountValueType[];

export const REDEMPTION_STATUSES = [
  "reserved",
  "redeemed",
  "released",
  "refunded",
] as const satisfies readonly RedemptionStatus[];

export const DISCOUNT_AUDIT_ACTIONS = [
  "created",
  "updated",
  "activated",
  "deactivated",
  "deleted",
] as const satisfies readonly DiscountAuditAction[];

export const DISCOUNT_CODE_MAX_LENGTH = 64;
export const REDEMPTION_REASON_MAX_LENGTH = 255;
export const MAX_PERCENT_BPS = 10000;
export const MIN_PAYABLE_PAISE = 100;

export const USAGE_COUNTED_STATUSES: readonly RedemptionStatus[] = ["redeemed"];

export const EMPTY_PRICING_BREAKDOWN: PricingBreakdown = {
  itemsSubtotalPaise: 0,
  deliveryFeePaise: 0,
  extraChargesPaise: 0,
  itemsDiscountPaise: 0,
  deliveryDiscountPaise: 0,
  totalBeforeFeePaise: 0,
  razorpayFeeGrossPaise: 0,
  razorpayFeeDiscountPaise: 0,
  razorpayFeeNetPaise: 0,
  grandTotalPaise: 0,
  appliedComponent: null,
  appliedAmountBeforePaise: 0,
  appliedDiscountPaise: 0,
  appliedAmountAfterPaise: 0,
};
