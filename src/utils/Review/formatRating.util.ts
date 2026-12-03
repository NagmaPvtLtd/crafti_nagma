/**
 * Renders an average the way every surface shows it: up to 2 decimals, with
 * trailing zeros trimmed. 4.6666 → "4.67", 4.5 → "4.5", 5 → "5", no reviews →
 * "0".
 *
 * Kept in a client-safe module so cards, product pages and the admin manager
 * can never disagree by a decimal.
 */
export function formatRating(
  average: number | string | null | undefined,
): string {
  const value = Number(average);
  if (!Number.isFinite(value) || value <= 0) return "0";
  return String(Number(value.toFixed(2)));
}
