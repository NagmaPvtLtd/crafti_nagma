import { z } from "zod";

import {
  indianPhoneSchema,
  indianPincodeSchema,
} from "../auth.profile.zod";

function requiredText(label: string, max: number) {
  return z
    .string()
    .trim()
    .min(1, `${label} is required`)
    .max(max, `${label} is too long`);
}

/**
 * `POST /api/user/checkout/profile` — the order form's eight fields.
 *
 * One schema for the modal and the route: name, phone and delivery address
 * only. Landmark, company name and GSTIN are not asked at checkout, so they are
 * not part of this input and cannot be cleared by it.
 */
export const checkoutProfileSchema = z.object({
  first_name: requiredText("First name", 100),
  last_name: requiredText("Last name", 100),
  phone: indianPhoneSchema.refine((value) => value !== "", {
    message: "Phone number is required",
  }),
  address_line_1: requiredText("Address line 1", 255),
  address_line_2: requiredText("Address line 2", 255),
  city: requiredText("City", 100),
  state: requiredText("State", 100),
  postal_code: indianPincodeSchema,
});

export type CheckoutProfileInput = z.input<typeof checkoutProfileSchema>;
export type CheckoutProfileData = z.output<typeof checkoutProfileSchema>;
