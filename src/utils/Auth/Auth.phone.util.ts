/* -------------------------------------------------------------------------- */
/*  Indian mobile numbers — one normaliser for storage, validation and display */
/* -------------------------------------------------------------------------- */

/**
 * @constant {string} INDIA_DIAL_CODE
 * @description Country code kept with every stored phone number. The `users.phone`
 *              column holds `+91XXXXXXXXXX`, never the bare ten digits, so a number
 *              copied to an invoice, a WhatsApp link or an admin screen keeps its
 *              country code without every caller re-adding it.
 */
export const INDIA_DIAL_CODE = "+91";

/** Digits in an Indian mobile number, without the country code. */
export const NATIONAL_MOBILE_LENGTH = 10;

/** A mobile number starts with 6-9; anything else is a landline. */
const NATIONAL_MOBILE_REGEX = /^[6-9]\d{9}$/;

/**
 * @brief Pulls the ten national digits out of whatever the user typed.
 *
 * @function nationalMobileDigits
 * @description Accepts `9876543210`, `+91 98765 43210`, `919876543210`,
 *              `098765-43210` and similar, and returns the national digits with no
 *              spaces, dashes, brackets or `+91`. A 12-digit value starting with `91`
 *              is the country code typed without the `+`, so those two digits are
 *              dropped. The result is NOT validated — `normalizeIndianMobile` is the
 *              checked accessor.
 *
 * @param {string | null | undefined} raw - Whatever the caller has, possibly formatted
 *
 * @returns {string} The national digits, possibly empty or the wrong length
 */
export function nationalMobileDigits(raw: string | null | undefined): string {
  const digits = (raw ?? "").replace(/\D/g, "");
  if (!digits) return "";

  const withCountryCode =
    digits.length === 12 && digits.startsWith("91")
      ? digits.slice(2)
      : digits;

  return withCountryCode;
}

/**
 * @brief Checks a value is a usable Indian mobile number.
 *
 * @function isValidIndianMobile
 * @description The single place that decides whether a phone is real: ten national
 *              digits starting 6-9, however the caller formatted it.
 *
 * @param {string | null | undefined} raw - Any format, with or without `+91`
 *
 * @returns {boolean} `true` for a valid Indian mobile number
 */
export function isValidIndianMobile(raw: string | null | undefined): boolean {
  return NATIONAL_MOBILE_REGEX.test(nationalMobileDigits(raw));
}

/**
 * @brief Normalises a phone to its bare ten national digits.
 *
 * @function normalizeIndianMobile
 * @description Used by the zod schemas before they decide the stored shape, and by
 *              the profile form so the input holds only the digits the user types
 *              (the `+91` is drawn as a fixed prefix).
 *
 * @param {string | null | undefined} raw - Any format, with or without `+91`
 *
 * @returns {string} The ten digits, or `""` when the value is not a valid mobile
 */
export function normalizeIndianMobile(raw: string | null | undefined): string {
  const national = nationalMobileDigits(raw);
  return NATIONAL_MOBILE_REGEX.test(national) ? national : "";
}

/**
 * @brief The one stored form of a phone number: `+91XXXXXXXXXX`.
 *
 * @function toIndianE164
 * @description What `users.phone` holds after this ticket. An empty or invalid value
 *              becomes `""`, which the callers treat as "no phone".
 *
 * @param {string | null | undefined} raw - Any format, with or without `+91`
 *
 * @returns {string} `+91` followed by ten digits, or `""`
 */
export function toIndianE164(raw: string | null | undefined): string {
  const national = normalizeIndianMobile(raw);
  return national ? `${INDIA_DIAL_CODE}${national}` : "";
}

/**
 * @brief Renders a phone the same way everywhere it is shown.
 *
 * @function formatIndianPhone
 * @description Valid numbers render as the stored `+91XXXXXXXXXX` form. Rows written
 *              before the `+91` storage rule still hold ten bare digits, so they are
 *              upgraded on read instead of showing without a country code. A value
 *              that is not a valid mobile is handed back trimmed rather than hidden,
 *              so bad legacy data stays visible to whoever can fix it.
 *
 * @param {string | null | undefined} raw - Stored phone, in either old or new shape
 *
 * @returns {string} Display value, or `""` when there is no phone
 */
export function formatIndianPhone(raw: string | null | undefined): string {
  return toIndianE164(raw) || (raw ?? "").trim();
}
