/**
 * profileCheckout.util.ts
 *
 * Which profile fields a shopper must have before a cart can become an order.
 *
 * This is the one list behind the checkout gate: `POST /api/user/orders`
 * refuses an order while a field is empty and names the fields it is missing,
 * `POST /api/user/checkout/profile` saves exactly these fields, and the
 * checkout modal renders only the ones the API said are missing.
 *
 * Deliberately excluded: `landmark`, `company_name` and `gstin`. The order form
 * asks for a delivery address, not for business details, and a missing landmark
 * must never stop a sale. `users.profile_completed` still uses its own stricter
 * rule; this list only answers "can this cart become an order?".
 */

/** The fields the order form collects, in the order it asks for them. */
export const CHECKOUT_PROFILE_FIELDS = [
  "first_name",
  "last_name",
  "phone",
  "address_line_1",
  "address_line_2",
  "city",
  "state",
  "postal_code",
] as const;

export type CheckoutProfileField = (typeof CHECKOUT_PROFILE_FIELDS)[number];

/** Anything that can answer the eight questions — a DB row, a profile, a form. */
export type CheckoutProfileSource = Partial<
  Record<CheckoutProfileField, string | null | undefined>
>;

/**
 * The fields of `profile` that are still empty, in form order.
 *
 * @param {CheckoutProfileSource} profile - Name, phone and address values
 *
 * @returns {CheckoutProfileField[]} Empty field names; an empty array means the
 *          profile can place an order
 */
export function missingCheckoutProfileFields(
  profile: CheckoutProfileSource,
): CheckoutProfileField[] {
  return CHECKOUT_PROFILE_FIELDS.filter(
    (field) => (profile[field] ?? "").trim() === "",
  );
}

/**
 * @param {CheckoutProfileSource} profile - Name, phone and address values
 * @returns {boolean} `true` when every checkout field is filled
 */
export function isCheckoutProfileComplete(
  profile: CheckoutProfileSource,
): boolean {
  return missingCheckoutProfileFields(profile).length === 0;
}
