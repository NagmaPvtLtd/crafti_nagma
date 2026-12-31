/**
 * formatCurrency.util.ts
 *
 * Single source of truth for formatting currency across the app.
 *
 * Currently hardcoded to INR (Indian Rupees) with the en-IN locale,
 * matching every local `inr()` helper that was doing the same thing.
 */

import { paiseToRupeesDecimal } from "../Discount/money.util";

export type CurrencyFormatOptions = {
  locale?: string;
  currency?: string;
  maximumFractionDigits?: number;
  minimumFractionDigits?: number;
};

export function formatPaise(
  paise: number,
  options?: CurrencyFormatOptions,
): string {
  return formatCurrency(Number(paiseToRupeesDecimal(paise)), options);
}

export function formatCurrency(
  value: number,
  options?: CurrencyFormatOptions,
): string {
  return new Intl.NumberFormat(
    options?.locale ?? "en-IN",
    {
      style: "currency",
      currency: options?.currency ?? "INR",
      maximumFractionDigits: options?.maximumFractionDigits ?? 2,
      minimumFractionDigits: options?.minimumFractionDigits,
    },
  ).format(value);
}
