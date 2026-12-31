import type {
  DiscountRule,
  PricingBreakdown,
} from "../../types/Discount/discount.types";
import { BASIS_POINTS_SCALE, MAX_PERCENT_BPS } from "./discount.constants";
import { calculateRazorpayFeePaise } from "./money.util";

export type PricingInput = {
  itemsSubtotalPaise: number;
  deliveryFeePaise: number;
  extraChargesPaise?: number;
  discount: DiscountRule | null;
};

function toNonNegativeInt(value: number | undefined | null): number {
  if (!Number.isFinite(value ?? NaN)) return 0;
  const number = Math.trunc(Number(value));
  return number > 0 ? number : 0;
}

export function componentDiscountPaise(
  rule: DiscountRule,
  componentPaise: number,
): number {
  const component = toNonNegativeInt(componentPaise);
  if (component === 0) return 0;

  if (rule.valueType === "flat") {
    const flat = toNonNegativeInt(rule.value);
    return Math.min(flat, component);
  }

  const bps = Math.min(toNonNegativeInt(rule.value), MAX_PERCENT_BPS);
  const raw = Math.floor((component * bps) / BASIS_POINTS_SCALE);
  const cap =
    rule.maxDiscountPaise === null || rule.maxDiscountPaise === undefined
      ? raw
      : Math.min(raw, toNonNegativeInt(rule.maxDiscountPaise));
  return Math.min(cap, component);
}

export function applyDiscount(input: PricingInput): PricingBreakdown {
  const itemsSubtotalPaise = toNonNegativeInt(input.itemsSubtotalPaise);
  const deliveryFeePaise = toNonNegativeInt(input.deliveryFeePaise);
  const extraChargesPaise = toNonNegativeInt(input.extraChargesPaise);
  const rule = input.discount;

  const itemsDiscountPaise =
    rule && rule.appliesTo === "items_subtotal"
      ? componentDiscountPaise(rule, itemsSubtotalPaise)
      : 0;
  const deliveryDiscountPaise =
    rule && rule.appliesTo === "delivery_fee"
      ? componentDiscountPaise(rule, deliveryFeePaise)
      : 0;

  const totalBeforeFeePaise =
    itemsSubtotalPaise -
    itemsDiscountPaise +
    deliveryFeePaise -
    deliveryDiscountPaise +
    extraChargesPaise;

  const razorpayFeeGrossPaise =
    calculateRazorpayFeePaise(totalBeforeFeePaise);

  const razorpayFeeDiscountPaise =
    rule && rule.appliesTo === "razorpay_fee"
      ? componentDiscountPaise(rule, razorpayFeeGrossPaise)
      : 0;

  const razorpayFeeNetPaise =
    razorpayFeeGrossPaise - razorpayFeeDiscountPaise;
  const grandTotalPaise = totalBeforeFeePaise + razorpayFeeNetPaise;

  let appliedComponent: PricingBreakdown["appliedComponent"] = null;
  let appliedAmountBeforePaise = 0;
  let appliedDiscountPaise = 0;
  let appliedAmountAfterPaise = 0;

  if (rule && rule.appliesTo === "items_subtotal" && itemsDiscountPaise > 0) {
    appliedComponent = "items_subtotal";
    appliedAmountBeforePaise = itemsSubtotalPaise;
    appliedDiscountPaise = itemsDiscountPaise;
    appliedAmountAfterPaise = itemsSubtotalPaise - itemsDiscountPaise;
  } else if (
    rule &&
    rule.appliesTo === "delivery_fee" &&
    deliveryDiscountPaise > 0
  ) {
    appliedComponent = "delivery_fee";
    appliedAmountBeforePaise = deliveryFeePaise;
    appliedDiscountPaise = deliveryDiscountPaise;
    appliedAmountAfterPaise = deliveryFeePaise - deliveryDiscountPaise;
  } else if (
    rule &&
    rule.appliesTo === "razorpay_fee" &&
    razorpayFeeDiscountPaise > 0
  ) {
    appliedComponent = "razorpay_fee";
    appliedAmountBeforePaise = razorpayFeeGrossPaise;
    appliedDiscountPaise = razorpayFeeDiscountPaise;
    appliedAmountAfterPaise = razorpayFeeNetPaise;
  }

  return {
    itemsSubtotalPaise,
    deliveryFeePaise,
    extraChargesPaise,
    itemsDiscountPaise,
    deliveryDiscountPaise,
    totalBeforeFeePaise,
    razorpayFeeGrossPaise,
    razorpayFeeDiscountPaise,
    razorpayFeeNetPaise,
    grandTotalPaise,
    appliedComponent,
    appliedAmountBeforePaise,
    appliedDiscountPaise,
    appliedAmountAfterPaise,
  };
}

export function hasDiscountEffect(result: PricingBreakdown): boolean {
  return result.appliedComponent !== null && result.appliedDiscountPaise > 0;
}
