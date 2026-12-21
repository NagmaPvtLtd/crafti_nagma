import { z } from "zod";

import { MAX_CART_QUANTITY } from "../../Cart/cartLimit.util";
import { PERSONALIZATION_TEXT_MAX } from "../../Order/personalization.util";

const variantId = z
  .string()
  .trim()
  .min(2, "A variant is required")
  .max(40, "That variant reference is not valid");

/** One shopper's personalization for a cart line. */
export const personalizationInputSchema = z.object({
  text: z
    .string()
    .trim()
    .max(
      PERSONALIZATION_TEXT_MAX,
      `Keep personalization under ${PERSONALIZATION_TEXT_MAX} characters`,
    )
    .nullish(),
  date: z.string().trim().max(64).nullish(),
});

/** `POST /api/user/cart/items` — quantity defaults to 1. */
export const cartAddSchema = z.object({
  variantId,
  quantity: z.number().int().min(1).max(MAX_CART_QUANTITY).default(1),
  personalization: personalizationInputSchema.nullish(),
});

/** `PATCH /api/user/cart/items/[variantId]` — 0 removes the line. */
export const cartUpdateSchema = z.object({
  quantity: z.number().int().min(0).max(MAX_CART_QUANTITY),
});

