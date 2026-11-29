/**
 * Compact social-proof counts: `435`, `1.0K`, `4.5K`, `9.95K`, `10K`, `1.0M`.
 *
 * Rules:
 *   - below 1,000        -> exact (`435`)
 *   - 1,000 - 9,994      -> `K`, up to 2 decimals, trailing zeros trimmed,
 *                           at least one decimal kept (`1.0K`, `4.5K`, `9.95K`)
 *   - 9,995 and above    -> integer `K` (`10K`, `12K`), so a rounded value
 *                           never prints `10.00K`
 *   - 999,500 and above  -> the same shape in `M` (`1.0M`, `4.53M`, `10M`)
 *
 * Only the public product page uses this. Staff surfaces (studio, trend report)
 * always show the exact number.
 */

const THOUSAND = 1_000;
const MILLION = 1_000_000;

/** Two decimals, trailing zeros trimmed, never fewer than one decimal. */
function trim(value: number): string {
  const fixed = value.toFixed(2).replace(/0+$/, "").replace(/\.$/, "");
  return fixed.includes(".") ? fixed : `${fixed}.0`;
}

export function formatCompactCount(value: number): string {
  const n = Number.isFinite(value) ? Math.max(0, Math.trunc(value)) : 0;

  if (n < THOUSAND) return String(n);

  /* Integer thresholds on purpose: `9995 / 1000` is 9.994999… in floating
     point, so comparing the quotient would print `9.99K` for 9,995. */
  if (n < 9_995) return `${trim(n / THOUSAND)}K`;
  if (n < 999_500) return `${Math.round(n / THOUSAND)}K`;

  if (n < 9_995_000) return `${trim(n / MILLION)}M`;
  return `${Math.round(n / MILLION)}M`;
}
