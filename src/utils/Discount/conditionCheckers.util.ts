import type { PoolConnection, RowDataPacket } from "mysql2/promise";
import { z } from "zod";

import type { DiscountConditions } from "../../types/Discount/discount.types";

export type DiscountConditionResult =
  | { ok: true }
  | {
      ok: false;
      code: string;
      details?: Record<string, number | string>;
    };

export type DiscountConditionContext = {
  conn: PoolConnection;
  userId: string;
  itemsSubtotalPaise: number;
  deliveryFeePaise: number;
  razorpayFeePaise: number;
  now: string;
};

export type DiscountConditionChecker = {
  key: string;
  label: string;
  description: string;
  valueSchema: z.ZodTypeAny;
  adminField: { kind: "boolean" | "paise"; label: string };
  reevaluateOnOrderEdit: boolean;
  evaluate: (
    value: unknown,
    ctx: DiscountConditionContext,
  ) => Promise<DiscountConditionResult> | DiscountConditionResult;
};

export const DISCOUNT_CONDITION_CHECKERS = {
  newUserOnly: {
    key: "newUserOnly",
    label: "New customers only",
    description: "Eligible only when the shopper has no paid or refunded order yet.",
    valueSchema: z.boolean(),
    adminField: { kind: "boolean", label: "Only for new customers" },
    reevaluateOnOrderEdit: false,
    evaluate: async (value, ctx) => {
      if (value !== true) return { ok: true };
      const [rows] = await ctx.conn.query<RowDataPacket[]>(
        `SELECT 1
           FROM orders
          WHERE user_id = ?
            AND payment_status IN ('paid', 'refunded')
          LIMIT 1`,
        [ctx.userId],
      );
      if (Array.isArray(rows) && rows.length > 0) {
        return { ok: false, code: "NEW_USER_ONLY" };
      }
      return { ok: true };
    },
  },
  minSubtotal: {
    key: "minSubtotal",
    label: "Minimum subtotal",
    description: "Eligible only when the goods subtotal is at least this amount.",
    valueSchema: z.number().int().min(0),
    adminField: { kind: "paise", label: "Minimum subtotal (Rs)" },
    reevaluateOnOrderEdit: true,
    evaluate: (value, ctx) => {
      const minimum = typeof value === "number" ? value : 0;
      if (ctx.itemsSubtotalPaise < minimum) {
        return {
          ok: false,
          code: "MIN_SUBTOTAL",
          details: {
            minSubtotalPaise: minimum,
            itemsSubtotalPaise: ctx.itemsSubtotalPaise,
          },
        };
      }
      return { ok: true };
    },
  },
} satisfies Record<string, DiscountConditionChecker>;

export type ValidateConditionsResult =
  | { ok: true; conditions: DiscountConditions }
  | { ok: false; code: string; message: string };

export function validateDiscountConditions(
  conditions: unknown,
): ValidateConditionsResult {
  if (
    conditions === null ||
    typeof conditions !== "object" ||
    Array.isArray(conditions)
  ) {
    return {
      ok: false,
      code: "INVALID_CONDITIONS",
      message: "Conditions must be an object",
    };
  }

  const entries = Object.entries(conditions as Record<string, unknown>);
  const normalized: DiscountConditions = {};

  for (const [key, value] of entries) {
    const checker = DISCOUNT_CONDITION_CHECKERS[key as keyof typeof DISCOUNT_CONDITION_CHECKERS];
    if (!checker) {
      return {
        ok: false,
        code: "UNKNOWN_CONDITION",
        message: `Unknown condition: ${key}`,
      };
    }
    const parsed = checker.valueSchema.safeParse(value);
    if (!parsed.success) {
      return {
        ok: false,
        code: "INVALID_CONDITION",
        message: `Invalid value for condition: ${key}`,
      };
    }
    normalized[key] = parsed.data;
  }

  return { ok: true, conditions: normalized };
}

export async function evaluateDiscountConditions(
  conditions: DiscountConditions,
  ctx: DiscountConditionContext,
  options: { mode: "cart" | "order_edit" },
): Promise<DiscountConditionResult> {
  const validated = validateDiscountConditions(conditions);
  if (!validated.ok) {
    return { ok: false, code: validated.code };
  }

  for (const [key, value] of Object.entries(validated.conditions)) {
    const checker = DISCOUNT_CONDITION_CHECKERS[key as keyof typeof DISCOUNT_CONDITION_CHECKERS];
    if (!checker) {
      return { ok: false, code: "UNKNOWN_CONDITION", details: { key } };
    }
    if (options.mode === "order_edit" && !checker.reevaluateOnOrderEdit) {
      continue;
    }
    const result = await checker.evaluate(value, ctx);
    if (!result.ok) return result;
  }

  return { ok: true };
}
