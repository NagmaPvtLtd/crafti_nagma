import { z } from "zod";

import { isValidIndianMobile, toIndianE164 } from "../Auth/Auth.phone.util";
import { checkNewPassword } from "../Auth/Auth.passwordPolicy.util";

/* -------------------------------------------------------------------------- */
/*  Phone                                                                     */
/* -------------------------------------------------------------------------- */

/**
 * Optional Indian mobile number.
 *
 * Accepts every format the app produces or a person types — `9876543210`,
 * `+91 98765 43210`, `919876543210` — and always resolves to the stored
 * `+91XXXXXXXXXX` shape. An empty string stays empty; an unparsable value is
 * rejected here instead of being stored as a half-number.
 */
export const indianPhoneSchema = z
  .string()
  .trim()
  .refine((value) => value === "" || isValidIndianMobile(value), {
    message: "Enter a valid 10-digit Indian mobile number",
  })
  .transform(toIndianE164);

/**
 * The profile form's phone field: required, and stored with the country code.
 *
 * Runs on top of `indianPhoneSchema`, so the `+91` is added once, here, and
 * every writer of `users.phone` — the browser form and the API route — sends
 * the same shape.
 */
const profilePhoneSchema = indianPhoneSchema.refine((value) => value !== "", {
  message: "Phone number is required",
});

/* -------------------------------------------------------------------------- */
/*  GSTIN                                                                     */
/* -------------------------------------------------------------------------- */

const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;

/** Digits and letters the GSTIN check digit is computed over, base 36. */
const GSTIN_ALPHABET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";

/**
 * @brief Computes the 15th (check) character of a GSTIN.
 *
 * @function gstinCheckCharacter
 * @description The GSTIN checksum is a mod-36 Luhn variant: each of the first
 *              fourteen characters is worth its base-36 value, multiplied by 1
 *              on even positions and 2 on odd ones. Products above 35 are folded
 *              back with their own digit sum, and the check character is whatever
 *              brings the total to a multiple of 36. Without this, any typo that
 *              happens to keep the 15-character shape passes the regex and is only
 *              refused later by the invoicing system.
 *
 * @param {string} firstFourteen - Uppercased GSTIN without its check character
 *
 * @returns {string} The character the GSTIN must end with
 */
function gstinCheckCharacter(firstFourteen: string): string {
  let sum = 0;

  for (let index = 0; index < firstFourteen.length; index += 1) {
    const value = GSTIN_ALPHABET.indexOf(firstFourteen[index]);
    const product = value * (index % 2 === 0 ? 1 : 2);
    sum += Math.floor(product / 36) + (product % 36);
  }

  return GSTIN_ALPHABET[(36 - (sum % 36)) % 36];
}

/**
 * @brief Full GSTIN validation: shape, state code and check digit.
 *
 * @function isValidGstin
 * @description The regex alone accepts `22AAAAA0000A1Z5`, a placeholder with a
 *              wrong check digit. State codes run 01-38, plus 97 (other territory)
 *              and 99 (centre jurisdiction / OIDAR), so a number can never claim a
 *              state that does not exist.
 *
 * @param {string} value - GSTIN in any case, untrimmed
 *
 * @returns {boolean} `true` when the number is structurally valid
 */
export function isValidGstin(value: string): boolean {
  const gstin = value.trim().toUpperCase();
  if (!GSTIN_REGEX.test(gstin)) return false;

  const stateCode = Number(gstin.slice(0, 2));
  const stateCodeValid =
    (stateCode >= 1 && stateCode <= 38) || stateCode === 97 || stateCode === 99;
  if (!stateCodeValid) return false;

  return gstinCheckCharacter(gstin.slice(0, 14)) === gstin[14];
}

/** Indian UPI ID: a short handle followed by `@` and the bank/PSP name. */
const UPI_ID_REGEX = /^[A-Za-z0-9._-]{2,64}@[A-Za-z]{2,64}$/;

export const upiIdSchema = z
  .string()
  .trim()
  .max(100, "UPI ID is too long")
  .refine((value) => value === "" || UPI_ID_REGEX.test(value), {
    message: "Enter a valid UPI ID like name@bank",
  });

const PINCODE_REGEX = /^[1-9][0-9]{5}$/;

/**
 * Six-digit Indian pincode, first digit 1-9.
 *
 * Shared by the profile form and the checkout order form so both refuse the
 * same values; `README_TYPESAFETY` forbids a second copy of the rule.
 */
export const indianPincodeSchema = z
  .string()
  .trim()
  .min(1, "Postal code is required")
  .refine((v) => PINCODE_REGEX.test(v), {
    message: "Enter a valid 6-digit pincode",
  });

function requiredText(label: string, max: number) {
  return z
    .string()
    .trim()
    .min(1, `${label} is required`)
    .max(max, `${label} is too long`);
}

export const profileUpdateSchema = z
  .object({
    first_name: requiredText("First name", 100),
    last_name: requiredText("Last name", 100),
    phone: profilePhoneSchema,

    address_line_1: requiredText("Address line 1", 255),
    address_line_2: requiredText("Address line 2", 255),
    landmark: requiredText("Landmark", 255),
    city: requiredText("City", 100),
    state: requiredText("State", 100),
    postal_code: indianPincodeSchema,

    company_name: z.string().trim().max(255).optional().default(""),
    gstin: z
      .string()
      .trim()
      .toUpperCase()
      .refine((v) => v === "" || isValidGstin(v), {
        message: "Enter a valid GSTIN — check the state code and last digit",
      })
      .optional()
      .default(""),
    upi_id: upiIdSchema.optional().default(""),

    currentPassword: z.string().max(200).optional().default(""),
    newPassword: z
      .string()
      .max(200, "Password is too long")
      .optional()
      .default(""),
    confirmPassword: z.string().max(200).optional().default(""),
  })
  .superRefine((data, ctx) => {
    const wantsChange =
      data.currentPassword.length > 0 ||
      data.newPassword.length > 0 ||
      data.confirmPassword.length > 0;

    if (!wantsChange) return;

    if (!data.newPassword) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["newPassword"],
        message: "New password is required",
      });
      return;
    }

    /* Length, breached-password list and "not your own email/name" live in
       one pure util so the browser form and the API route agree exactly. The
       account-specific half is checked again in the route, which knows the
       signed-in user's email and name. */
    const policyError = checkNewPassword(data.newPassword);
    if (policyError) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["newPassword"],
        message: policyError,
      });
      return;
    }

    if (!data.confirmPassword) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["confirmPassword"],
        message: "Please confirm your new password",
      });
      return;
    }

    if (data.newPassword !== data.confirmPassword) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["confirmPassword"],
        message: "Passwords do not match",
      });
    }
  });

export type ProfileUpdateInput = z.input<typeof profileUpdateSchema>;
export type ProfileUpdateData = z.output<typeof profileUpdateSchema>;
