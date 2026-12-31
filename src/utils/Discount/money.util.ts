import {
  BASIS_POINTS_SCALE,
  PAISE_PER_RUPEE,
  RAZORPAY_TOTAL_FEE_BPS,
} from "./discount.constants";

export function parseDecimalToPaise(value: string | number): number {
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return 0;
    return Math.round(value * PAISE_PER_RUPEE);
  }

  const raw = String(value ?? "").trim();
  if (!raw) return 0;

  const match = raw.match(/^(-)?(\d+)(?:\.(\d+))?$/);
  if (!match) {
    const parsed = Number(raw);
    if (!Number.isFinite(parsed)) return 0;
    return Math.round(parsed * PAISE_PER_RUPEE);
  }

  const negative = match[1] === "-";
  const whole = Number(match[2]);
  const fractionDigits = match[3] ?? "";
  const fraction = Number((fractionDigits + "00").slice(0, 2));
  const paise = whole * PAISE_PER_RUPEE + fraction;
  return negative ? -paise : paise;
}

export function paiseToRupeesDecimal(paise: number): string {
  const safe = Number.isFinite(paise) ? Math.round(paise) : 0;
  const negative = safe < 0;
  const absolute = Math.abs(safe);
  const whole = Math.floor(absolute / PAISE_PER_RUPEE);
  const fraction = absolute % PAISE_PER_RUPEE;
  return `${negative ? "-" : ""}${whole}.${String(fraction).padStart(2, "0")}`;
}

export function paiseToRupees(paise: number): number {
  return Number(paiseToRupeesDecimal(paise));
}

export function calculateRazorpayFeePaise(basePaise: number): number {
  const safe =
    Number.isFinite(basePaise) && basePaise > 0 ? Math.trunc(basePaise) : 0;
  return Math.round((safe * RAZORPAY_TOTAL_FEE_BPS) / BASIS_POINTS_SCALE);
}
