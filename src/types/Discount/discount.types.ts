export type DiscountAppliesTo = "items_subtotal" | "delivery_fee" | "razorpay_fee";

export type DiscountValueType = "flat" | "percent";

export type RedemptionStatus = "reserved" | "redeemed" | "released" | "refunded";

export type DiscountAuditAction =
  | "created"
  | "updated"
  | "activated"
  | "deactivated"
  | "deleted";

export type DiscountConditions = Record<string, unknown>;

export type DiscountRule = {
  appliesTo: DiscountAppliesTo;
  valueType: DiscountValueType;
  value: number;
  maxDiscountPaise: number | null;
};

export type DiscountSnapshot = {
  id: string;
  code: string;
  appliesTo: DiscountAppliesTo;
  valueType: DiscountValueType;
  value: number;
  maxDiscountPaise: number | null;
  conditions: DiscountConditions;
  usageLimit: number | null;
  perUserLimit: number | null;
  priority: number;
  startsAt: string | null;
  endsAt: string | null;
  isActive: boolean;
  snapshotAt: string;
};

export type PricingBreakdown = {
  itemsSubtotalPaise: number;
  deliveryFeePaise: number;
  extraChargesPaise: number;
  itemsDiscountPaise: number;
  deliveryDiscountPaise: number;
  totalBeforeFeePaise: number;
  razorpayFeeGrossPaise: number;
  razorpayFeeDiscountPaise: number;
  razorpayFeeNetPaise: number;
  grandTotalPaise: number;
  appliedComponent: DiscountAppliesTo | null;
  appliedAmountBeforePaise: number;
  appliedDiscountPaise: number;
  appliedAmountAfterPaise: number;
};

export type AppliedCartDiscount = {
  id: string;
  code: string;
  appliesTo: DiscountAppliesTo;
  valueType: DiscountValueType;
  value: number;
  maxDiscountPaise: number | null;
  discountAmountPaise: number;
};

export type CartDiscountNotice = {
  reason: string;
  code: string;
  message: string;
  discountCode: string;
};

export type DiscountView = {
  id: string;
  code: string;
  appliesTo: DiscountAppliesTo;
  valueType: DiscountValueType;
  value: number;
  maxDiscountPaise: number | null;
  conditions: DiscountConditions;
  usageLimit: number | null;
  perUserLimit: number | null;
  priority: number;
  startsAt: string | null;
  endsAt: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string | null;
};

export type DiscountStatsItem = {
  discountId: string;
  code: string;
  appliesTo: DiscountAppliesTo;
  valueType: DiscountValueType;
  value: number;
  maxDiscountPaise: number | null;
  isActive: boolean;
  totalUses: number;
  uniqueUsers: number;
  totalDiscountGivenPaise: number;
  grossAmountPaise: number;
  netAmountPaise: number;
};

export type DiscountStatsTotals = {
  totalUses: number;
  totalDiscountGivenPaise: number;
  grossAmountPaise: number;
  netAmountPaise: number;
};

export type DiscountStatsResponse = {
  ok: true;
  generatedAt: string;
  query: {
    discountId: string | null;
    from: string | null;
    to: string | null;
  };
  stats: DiscountStatsItem[];
  totals: DiscountStatsTotals;
};
