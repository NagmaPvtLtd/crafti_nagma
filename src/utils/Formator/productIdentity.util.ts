/**
 * productIdentity.util.ts
 *
 * One readable identity scheme for products and their variants.
 *
 *   product  → {PREFIX}-P{YY}00-{last 4 of product id}
 *   variant  → {PREFIX}-P{YY}{NN}-{last 4 of variant id}-{VALUE-VALUE}
 *
 * `PREFIX` is the four letters the product code was born with, read back from
 * the stored code — so it never moves: renaming the product, regenerating its
 * variants or quoting the SKU on WhatsApp all see the same letters. Those
 * letters are random (see `randomProductCodePrefix`), which keeps a SKU from
 * being guessable from the product name alone.
 *
 *   product code AGE-C2600-JB29 (born from CHARGER COVER)
 *   its Red / Large variant → AGE-C2601-3S52-RED-LARGE
 */

const PREFIX_LENGTH = 4;
const SKU_MAX_LENGTH = 100;

/** Fallback when a code carries no readable prefix (a hand-typed short code). */
const CODE_PREFIX_FALLBACK = "PRD";

/**
 * @function randomProductCodePrefix
 * @description "Charger Cover" → e.g. "COVR". Picks `PREFIX_LENGTH` distinct
 *              alphanumeric characters from the whole name (spaces and
 *              punctuation ignored), uppercased; repeats of the same letter are
 *              skipped so each pick contributes a unique char, and a short name
 *              is padded with `X`.
 *
 *              Call this **once**, while creating the product row.
 *              `buildProductCode` stores the result inside the code and every
 *              later SKU reads it back with `productCodePrefix(code)`, so
 *              calling it again would give a product a second, different
 *              prefix and break the SKUs already quoted to customers.
 *
 * @param {string} name - The product name as typed by the manager
 * @returns {string} Four uppercase characters
 */
export function randomProductCodePrefix(name: string): string {
  const letters = name.replace(/[^a-zA-Z0-9]/g, "").toUpperCase();

  if (letters.length === 0) {
    return "PRD".padEnd(PREFIX_LENGTH, "X");
  }

  const picked: string[] = [];
  const seen = new Set<string>();
  const indices = Array.from({ length: letters.length }, (_, i) => i);

  // Fisher-Yates shuffle, stopped early once we have enough distinct letters.
  for (let i = indices.length - 1; i > 0 && picked.length < PREFIX_LENGTH; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [indices[i], indices[j]] = [indices[j], indices[i]];

    const candidate = letters[indices[i]];
    if (!seen.has(candidate)) {
      seen.add(candidate);
      picked.push(candidate);
    }
  }

  return picked.join("").padEnd(PREFIX_LENGTH, "X");
}

/**
 * @function productCodePrefix
 * @description The prefix a stored code actually carries: the four (or fewer)
 *              letters before the first dash, uppercased, padded with `X` when
 *              the code was typed by hand instead of generated.
 *
 *              Every SKU is built from this, never from the product name, so
 *              renaming a product or regenerating its variants cannot move the
 *              SKU a customer already has in a WhatsApp chat.
 *
 * @param {string} code - `products.code` as stored
 * @returns {string} Four uppercase characters
 */
export function productCodePrefix(code: string): string {
  const beforeDash = code.split("-")[0].replace(/[^A-Za-z0-9]/g, "");
  const prefix = (beforeDash || CODE_PREFIX_FALLBACK)
    .toUpperCase()
    .slice(0, PREFIX_LENGTH);

  return prefix.padEnd(PREFIX_LENGTH, "X");
}

/** 2026 → "26". */
export function productYearToken(date: Date = new Date()): string {
  return String(date.getFullYear()).slice(-2);
}

/**
 * Base product code: PREFIX-PYY00 + the last four characters of its id.
 *
 * The only place a prefix is drawn, and it happens once per product.
 */
export function buildProductCode(
  name: string,
  productId: string,
  date: Date = new Date(),
): string {
  const year = productYearToken(date);
  return `${randomProductCodePrefix(name)}-P${year}00-${productId.slice(-4)}`;
}

/** One option value as a SKU token: "Rose Pink" → "ROSE-PINK". */
export function skuToken(value: string): string {
  return (
    value
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 24) || "V"
  );
}

/**
 * Variant SKU: PREFIX-PYY{sequence}-{last 4 of variant id}-{values}.
 * `sequence` is 1-based within its product, `PREFIX` comes from `productCode`.
 */
export function buildVariantSku({
  productCode,
  variantId,
  sequence,
  values,
  date = new Date(),
}: {
  productCode: string;
  variantId: string;
  sequence: number;
  values: string[];
  date?: Date;
}): string {
  const year = productYearToken(date);
  const sequenceToken = String(Math.max(1, Math.trunc(sequence))).padStart(
    2,
    "0",
  );

  const parts = [
    productCodePrefix(productCode),
    `P${year}${sequenceToken}`,
    variantId.slice(-4),
    ...values.map(skuToken),
  ];

  return parts.join("-").slice(0, SKU_MAX_LENGTH);
}
