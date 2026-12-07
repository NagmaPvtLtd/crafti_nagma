/* -------------------------------------------------------------------------- */
/*  Pricing suggestions                                                       */
/* -------------------------------------------------------------------------- */

/**
 * @brief The price a brand-new variant starts at.
 *
 * @description
 * ₹0 on purpose. The only real price is the one the pricing quiz works out
 * from the manager's answers (material + productive hour × making time +
 * packaging, then margin — see `quizPriceBreakdown`), and the API cannot know
 * those. A flat ₹100 here used to look like a calculated suggestion, so a
 * manager could ship a catalogue at a placeholder rate. Zero is obviously
 * not a price, and the generate form refuses to create variants at ₹0 until
 * the quiz (or the manager) fills one in.
 */
export const QUIZ_SUGGESTED_PRICE = 0;

/**
 * @brief Share of paid hours that is actually productive.
 *
 * @description
 * Setup, breaks and idle time eat into paid hours. Only this share of the
 * month is treated as work that can be charged to a product.
 */
export const PRODUCTIVE_HOUR_SHARE = 0.85;

/** Rounding choices offered by the pricing quiz. */
export type QuizRounding = "floor" | "ceil" | "original";

export interface PricingInput {
  /** How many option values the product exposes (Colour × Size …). */
  optionValueCount?: number;
  /** How many categories the product is filed under. */
  categoryCount?: number;
  /** Delivery the customer is charged — excluded from the item price. */
  deliveryCharges?: number;
}

/**
 * @brief The price a new variant starts at when the request carries none.
 *
 * @description
 * Intentionally not a calculation: the cost model lives in the quiz
 * (`quizCost`, `quizPriceBreakdown`) because it needs answers the server does
 * not collect — monthly salary, hours per day, working days, material, making
 * time, packaging and margin. Guessing them from the option/category counts
 * would produce a number nobody verified, which is exactly the mistake this
 * fallback avoids. Returns `QUIZ_SUGGESTED_PRICE`.
 */
export function suggestPrice(input: PricingInput = {}): number {
  void input;
  return QUIZ_SUGGESTED_PRICE;
}

/**
 * @brief Paid hours in a month that can actually be billed.
 *
 * @description
 * Working days × hours per day, minus the non-productive share
 * (`PRODUCTIVE_HOUR_SHARE`). Dividing a monthly salary by total attendance
 * hours would understate the real cost of one productive hour.
 */
export function productiveHoursPerMonth(
  hoursPerDay: number,
  daysPerMonth: number,
): number {
  const hours =
    Math.max(0, hoursPerDay) *
    Math.max(0, daysPerMonth) *
    PRODUCTIVE_HOUR_SHARE;
  return Math.round(hours * 10) / 10;
}

/**
 * @brief Monthly labour cost spread over the productive hours it buys.
 *
 * @description
 * `null` means "cannot be known", never zero: with 0 or fewer productive hours
 * there is no divisor, and returning ₹0/hour used to make labour vanish from
 * the cost, so the quiz quietly suggested a price below what the piece costs.
 * Callers refuse to move on until the hours are filled in instead.
 *
 * @param {number} monthlySalary - What the month of work is paid
 * @param {number} productiveHours - Billed hours in that month (must be > 0)
 *
 * @returns {number | null} ₹ per productive hour, or `null` when it cannot be computed
 */
export function hourlyLabourRate(
  monthlySalary: number,
  productiveHours: number,
): number | null {
  if (!Number.isFinite(monthlySalary) || monthlySalary <= 0) return null;
  if (!Number.isFinite(productiveHours) || productiveHours <= 0) return null;
  return monthlySalary / productiveHours;
}

export interface QuizPriceInput {
  /** Material / yarn cost for one piece. */
  materialCost: number;
  /** Minutes of productive work one piece takes. */
  minutes: number;
  /**
   * Hourly labour rate from `hourlyLabourRate`. When that returns `null` the
   * rate is unknown, and `quizCost` refuses to price the piece instead of
   * treating labour as free.
   */
  hourlyRate: number | null;
  /** Packaging for one piece. */
  packagingCost: number;
  /** Markup over cost, in percent. */
  marginPercent: number;
}

/**
 * @brief What one piece costs to make (material + labour + packaging).
 *
 * @description
 * `NaN` means the cost cannot be known yet — no hourly rate, no making time. It
 * is never 0, because a ₹0 cost would let every price through the loss check.
 */
export function quizCost(input: QuizPriceInput): number {
  if (input.hourlyRate === null || !Number.isFinite(input.hourlyRate)) {
    return NaN;
  }
  if (!Number.isFinite(input.minutes) || input.minutes <= 0) return NaN;

  const labour =
    (Math.max(0, input.minutes) / 60) * Math.max(0, input.hourlyRate);
  const cost =
    Math.max(0, input.materialCost) + labour + Math.max(0, input.packagingCost);
  return Math.round(cost * 100) / 100;
}

/**
 * Margin the quiz will compute with, in percent. A negative margin is allowed
 * on purpose: it is how the admin sees that the current answers price a piece
 * below what it costs to make. The floor keeps the price at ₹0 instead of a
 * negative number, and the ceiling stops a mis-typed labour hour (say 900% by
 * accident) from turning into an absurd suggestion nobody asked to see.
 */
export const QUIZ_MARGIN_PERCENT = { min: -100, max: 1000 } as const;

/**
 * @brief Keeps a margin inside the range the quiz can reason about.
 *
 * @function clampMarginPercent
 * @description `NaN`/`Infinity` read as 0, so a cleared field never poisons the
 *              price. Everything else lands in `QUIZ_MARGIN_PERCENT`.
 *
 * @param {number} value - Raw margin in percent, possibly negative
 *
 * @returns {number} Margin between -100 and 1000
 */
export function clampMarginPercent(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(
    QUIZ_MARGIN_PERCENT.max,
    Math.max(QUIZ_MARGIN_PERCENT.min, value),
  );
}

/**
 * What the quiz shows besides the price: whether the margin had to be clamped
 * and whether the current answers sell at a loss.
 */
export interface QuizPriceBreakdown {
  /** Cost of one piece, as `quizCost` computed it. */
  cost: number;
  /** Selling price after the margin, clamped to ₹0 and above. */
  price: number;
  /** Margin actually used — the clamped value, not the raw input. */
  marginPercent: number;
  /** `true` when the raw margin was outside `QUIZ_MARGIN_PERCENT`. */
  marginClamped: boolean;
  /** `price - cost`; negative means a loss on every piece. */
  profitPerPiece: number;
  /** `true` while the price does not cover the cost. */
  isLoss: boolean;
}

/**
 * @brief Everything the pricing quiz needs to show one price honestly.
 *
 * @function quizPriceBreakdown
 * @description `quizPrice` clamped the margin to zero, so a negative margin
 *              silently became "sell at cost" and the admin never learned the
 *              inputs were wrong. The breakdown keeps the loss visible — the UI
 *              flags it and refuses to apply a below-cost price — while the
 *              stored price can still never be negative.
 *
 * @param {QuizPriceInput} input - Material, labour, packaging and margin
 *
 * @returns {QuizPriceBreakdown} Cost, price, clamped margin and the loss flags
 */
export function quizPriceBreakdown(input: QuizPriceInput): QuizPriceBreakdown {
  const cost = quizCost(input);
  const marginPercent = clampMarginPercent(input.marginPercent);
  const rawPrice = cost * (1 + marginPercent / 100);
  const price = Math.round(Math.max(0, rawPrice) * 100) / 100;

  return {
    cost,
    price,
    marginPercent,
    marginClamped: marginPercent !== input.marginPercent,
    profitPerPiece: Math.round((price - cost) * 100) / 100,
    isLoss: price < cost,
  };
}

/**
 * @brief Suggested selling price: cost plus margin.
 *
 * @description Thin wrapper over `quizPriceBreakdown`, kept for the callers that
 *              only need the number. A negative margin now lowers the price
 *              instead of being clamped away, so callers that care must read the
 *              breakdown rather than assume the price covers the cost.
 */
export function quizPrice(input: QuizPriceInput): number {
  return quizPriceBreakdown(input).price;
}

/**
 * @brief Snap a price to a readable ending.
 *
 * @description
 * `floor` → largest ₹…99 below the price, `ceil` → smallest ₹…99 at or above
 * it, `original` → untouched. So 487.34 becomes 399, 499 or 487.34.
 */
export function roundQuizPrice(price: number, mode: QuizRounding): number {
  if (!(price > 0)) return 0;
  if (mode === "original") return Math.round(price * 100) / 100;

  const step = 100;
  const snapped =
    (mode === "floor"
      ? Math.floor((price + 1) / step)
      : Math.ceil((price + 1) / step)) *
      step -
    1;

  // Below ₹100 the charm ending would go negative — keep a plain round instead.
  return snapped >= 9 ? snapped : Math.max(1, Math.round(price));
}
