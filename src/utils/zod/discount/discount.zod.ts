import { z } from "zod";

import type {
  DiscountAppliesTo,
  DiscountValueType,
} from "../../../types/Discount/discount.types";
import {
  DISCOUNT_APPLIES_TO_VALUES,
  DISCOUNT_CODE_MAX_LENGTH,
  DISCOUNT_VALUE_TYPES,
  MAX_PERCENT_BPS,
} from "../../Discount/discount.constants";

const discountCode = z
  .string()
  .trim()
  .toUpperCase()
  .min(2, "Enter a coupon code")
  .max(DISCOUNT_CODE_MAX_LENGTH, "Coupon code is too long")
  .regex(
    /^[A-Z0-9][A-Z0-9_-]+$/,
    "Use letters, numbers, hyphens or underscores only",
  );

const sqlDateTime = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/, "Use a valid datetime");

const positiveInt = z.number().int().positive();

const discountRowId = z
  .string()
  .trim()
  .min(10, { error: "Use a valid discount id" })
  .max(40, { error: "Use a valid discount id" });

export const discountParamsSchema = z.object({
  discountId: discountRowId,
});

export const orderDiscountParamsSchema = z.object({
  orderId: z
    .string()
    .trim()
    .min(10, { error: "Use a valid order id" })
    .max(40, { error: "Use a valid order id" }),
});

export const applyCouponSchema = z.object({
  code: discountCode,
});

const discountFields = {
  code: discountCode,
  appliesTo: z.enum(DISCOUNT_APPLIES_TO_VALUES, {
    error: "Choose what the coupon applies to",
  }),
  valueType: z.enum(DISCOUNT_VALUE_TYPES, {
    error: "Choose flat or percent",
  }),
  value: positiveInt,
  maxDiscount: positiveInt.nullable().optional().default(null),
  conditions: z.record(z.string(), z.unknown()).default({}),
  usageLimit: positiveInt.nullable().optional().default(null),
  perUserLimit: positiveInt.nullable().optional().default(null),
  priority: z.number().int().min(-1000000).max(1000000).default(0),
  startsAt: sqlDateTime.nullable().optional().default(null),
  endsAt: sqlDateTime.nullable().optional().default(null),
  isActive: z.boolean().default(true),
};

type DiscountShape = {
  appliesTo: DiscountAppliesTo;
  valueType: DiscountValueType;
  value: number;
  maxDiscount: number | null | undefined;
  startsAt: string | null | undefined;
  endsAt: string | null | undefined;
};

function refineDiscount(
  value: DiscountShape,
  ctx: z.RefinementCtx,
): void {
  if (value.valueType === "percent") {
    if (value.value < 100) {
      ctx.addIssue({
        code: "custom",
        path: ["value"],
        message: "A percent discount must be at least 1%",
      });
    }
    if (value.value > MAX_PERCENT_BPS) {
      ctx.addIssue({
        code: "custom",
        path: ["value"],
        message: "A percent discount cannot be above 100%",
      });
    }
  } else if (value.maxDiscount !== null && value.maxDiscount !== undefined) {
    ctx.addIssue({
      code: "custom",
      path: ["maxDiscount"],
      message: "A flat discount cannot have a maximum cap",
    });
  }

  if (value.startsAt && value.endsAt && value.endsAt <= value.startsAt) {
    ctx.addIssue({
      code: "custom",
      path: ["endsAt"],
      message: "The end time must be after the start time",
    });
  }
}

export const adminDiscountCreateSchema = z
  .object(discountFields)
  .superRefine(refineDiscount);

export const adminDiscountUpdateSchema = z.object({
  code: discountCode.optional(),
  appliesTo: z.enum(DISCOUNT_APPLIES_TO_VALUES).optional(),
  valueType: z.enum(DISCOUNT_VALUE_TYPES).optional(),
  value: positiveInt.optional(),
  maxDiscount: positiveInt.nullable().optional(),
  conditions: z.record(z.string(), z.unknown()).optional(),
  usageLimit: positiveInt.nullable().optional(),
  perUserLimit: positiveInt.nullable().optional(),
  priority: z.number().int().min(-1000000).max(1000000).optional(),
  startsAt: sqlDateTime.nullable().optional(),
  endsAt: sqlDateTime.nullable().optional(),
  isActive: z.boolean().optional(),
});

export const adminDiscountListQuerySchema = z.object({
  search: z
    .string()
    .trim()
    .max(100, { error: "Search must be at most 100 characters" })
    .default(""),
  status: z.enum(["all", "active", "inactive"]).default("all"),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});

export const discountReportQuerySchema = z.object({
  discountId: discountRowId.optional(),
  from: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD")
    .optional(),
  to: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD")
    .optional(),
});

export type ApplyCouponInput = z.infer<typeof applyCouponSchema>;
export type AdminDiscountCreateInput = z.infer<
  typeof adminDiscountCreateSchema
>;
export type AdminDiscountUpdateInput = z.infer<
  typeof adminDiscountUpdateSchema
>;
export type AdminDiscountListQuery = z.infer<
  typeof adminDiscountListQuerySchema
>;
export type DiscountReportQuery = z.infer<typeof discountReportQuerySchema>;

export type AdminDiscountListResponse = {
  ok: true;
  generatedAt: string;
  query: AdminDiscountListQuery;
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
  discounts: import("../../../types/Discount/discount.types").DiscountView[];
};
