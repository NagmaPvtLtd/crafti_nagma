import { z } from "zod";

export const EXTRA_CHARGE_MAX = 100000;

/** `PATCH /api/manager/orders/[orderId]/items/[itemId]/extra-charge` — ₹0 to ₹1,00,000, up to 2 decimals. */
export const orderItemExtraChargeSchema = z.object({
  extraCharge: z
    .number()
    .finite()
    .min(0, "Enter an amount of 0 or more")
    .max(EXTRA_CHARGE_MAX, `Enter an amount up to ${EXTRA_CHARGE_MAX}`)
    .refine(
      (value) => Math.abs(value * 100 - Math.round(value * 100)) < 1e-6,
      "Enter an amount with at most 2 decimals",
    ),
});

export type OrderItemExtraChargeInput = z.infer<
  typeof orderItemExtraChargeSchema
>;
