"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { ArrowLeft, ArrowRight, Sparkles, Wand2 } from "lucide-react";

import StudioModal from "./StudioModal";
import {
  QUIZ_MARGIN_PERCENT,
  hourlyLabourRate,
  productiveHoursPerMonth,
  quizCost,
  quizPriceBreakdown,
  roundQuizPrice,
  type QuizRounding,
} from "../../../../utils/Pricing/pricing.util";
import { formatCurrency } from "../../../../utils/Formator/formatCurrency.util";
import { inputClass } from "../../utils/Form/fieldStyles";

/** Money with up to two decimals — the quiz deals in paise-accurate rates. */
const money = (value: number) =>
  formatCurrency(value, { maximumFractionDigits: 2 });

/** Empty or invalid input reads as 0 instead of NaN. */
const toNumber = (value: string) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
};

/**
 * Margin keeps its sign: a negative percentage is how the admin sees that the
 * piece is priced below cost. The range itself is clamped inside the pricing
 * util, which also reports whether it had to.
 */
const toSignedNumber = (value: string) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

/** 487.34 stays "487.34", 499 becomes "499". */
const asInputValue = (value: number) =>
  Number.isInteger(value) ? String(value) : value.toFixed(2);

/** No month is longer than 31 days, so the field cannot hold more. */
const MAX_DAYS_PER_MONTH = 31;

/** Digits only, capped at 31 — pasting or typing 45 lands on 31. */
const clampDaysPerMonth = (raw: string) => {
  const digits = raw.replace(/[^0-9]/g, "");
  if (!digits) return "";
  return String(Math.min(Number(digits), MAX_DAYS_PER_MONTH));
};

/** The making-time field can be read in minutes or in hours. */
type TimeUnit = "min" | "hr";

/* Chevron for the time-unit select, inlined so the modal needs no extra
   asset: a select keeps its own (taller) line box, and an `appearance-none`
   one would lose the platform arrow it relies on. */
const TIME_UNIT_CHEVRON =
  "url(\"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 10 6' fill='none' stroke='%2378716c' stroke-width='1.5' stroke-linecap='round' stroke-linejoin='round'><path d='M1 1l4 4 4-4'/></svg>\")";

/** Step 1 answers — the same numbers for every product, so they are remembered. */
type LabourAnswers = {
  monthlySalary: string;
  hoursPerDay: string;
  daysPerMonth: string;
};

const LABOUR_DEFAULTS: LabourAnswers = {
  monthlySalary: "15000",
  hoursPerDay: "8",
  daysPerMonth: "26",
};

/**
 * Session storage key for the step 1 answers. They live in the tab session, like
 * the other remembered UI state (`WhatsappFloating`, `Heartbeat.hook`), so the
 * quiz opens where the manager left it instead of starting from scratch.
 */
const LABOUR_SESSION_KEY = "crafti:pricing-quiz:labour";

/** Reads the saved answers, falling back to the defaults for anything missing. */
function readLabourAnswers(): LabourAnswers {
  try {
    const raw = window.sessionStorage.getItem(LABOUR_SESSION_KEY);
    if (!raw) return LABOUR_DEFAULTS;

    const saved = JSON.parse(raw) as Partial<LabourAnswers> | null;
    return {
      monthlySalary:
        typeof saved?.monthlySalary === "string"
          ? saved.monthlySalary
          : LABOUR_DEFAULTS.monthlySalary,
      hoursPerDay:
        typeof saved?.hoursPerDay === "string"
          ? saved.hoursPerDay
          : LABOUR_DEFAULTS.hoursPerDay,
      daysPerMonth:
        typeof saved?.daysPerMonth === "string"
          ? clampDaysPerMonth(saved.daysPerMonth)
          : LABOUR_DEFAULTS.daysPerMonth,
    };
  } catch {
    /* storage blocked (private mode) — the defaults still work */
    return LABOUR_DEFAULTS;
  }
}

/** Saves a copy of the answers; a failed write must never break the quiz. */
function writeLabourAnswers(answers: LabourAnswers) {
  try {
    window.sessionStorage.setItem(LABOUR_SESSION_KEY, JSON.stringify(answers));
  } catch {
    /* storage full or blocked — the quiz keeps working without it */
  }
}

/** Only the legible decimals matter when minutes become hours (45 → 0.75). */
const asTimeValue = (value: number) =>
  Number.isInteger(value) ? String(value) : value.toFixed(2);

const SUBTITLE_KEYS = ["subtitle1", "subtitle2", "subtitle3"] as const;

const ROUNDING_KEYS: Record<QuizRounding, string> = {
  floor: "rounding.floor",
  ceil: "rounding.ceil",
  original: "rounding.original",
};

/**
 * Small "quiz" pill that sits above a price field. It opens a dialog that
 * builds a price from labour rate, material and margin, then hands the chosen
 * amount back to the caller.
 *
 * Step 1 — monthly salary + working hours → hourly labour rate.
 * Step 2 — material, making time, packaging, margin → price.
 * Step 3 — floor / ceil / original ending, or a typed amount.
 */
export default function PricingQuizButton({
  onUse,
  label,
}: {
  onUse: (price: number) => void;
  label?: string;
}) {
  const t = useTranslations("manager.quiz");
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState(0);

  /* Starts on the defaults so the server HTML and the first client render
     agree; the saved answers are read when the quiz is opened. */
  const [labour, setLabour] = useState<LabourAnswers>(LABOUR_DEFAULTS);
  const { monthlySalary, hoursPerDay, daysPerMonth } = labour;

  const [materialCost, setMaterialCost] = useState("");
  const [makingTime, setMakingTime] = useState("");
  const [timeUnit, setTimeUnit] = useState<TimeUnit>("min");
  const [packagingCost, setPackagingCost] = useState("");
  const [marginPercent, setMarginPercent] = useState("30");

  const [rounding, setRounding] = useState<QuizRounding | "custom">("original");
  const [typedPrice, setTypedPrice] = useState("");

  const productiveHours = productiveHoursPerMonth(
    toNumber(hoursPerDay),
    toNumber(daysPerMonth),
  );
  /* `null` = the answers do not define a rate. Never ₹0, which would make
     labour free and suggest a price below cost. */
  const hourlyRate = hourlyLabourRate(
    toNumber(monthlySalary),
    productiveHours,
  );
  const hasHourlyRate = hourlyRate !== null;
  const rate = hourlyRate ?? 0;

  /** The cost model always works in minutes, whatever unit is on screen. */
  const makingMinutes =
    timeUnit === "hr" ? toNumber(makingTime) * 60 : toNumber(makingTime);

  /** Switching the unit rewrites the value so the same time is still shown. */
  const changeTimeUnit = (next: TimeUnit) => {
    if (next === timeUnit) return;
    const current = toNumber(makingTime);
    if (current > 0) {
      setMakingTime(
        asTimeValue(next === "hr" ? current / 60 : current * 60),
      );
    }
    setTimeUnit(next);
  };

  const priceInput = {
    materialCost: toNumber(materialCost),
    minutes: makingMinutes,
    hourlyRate,
    packagingCost: toNumber(packagingCost),
    marginPercent: toSignedNumber(marginPercent),
  };
  const cost = quizCost(priceInput);
  const breakdown = quizPriceBreakdown(priceInput);
  const suggested = breakdown.price;

  /* Below-cost prices are shown, never applied: the admin has to see the loss
     and fix the inputs before the quiz hands a number back. */
  const isLoss = breakdown.isLoss && cost > 0;

  /* An unknown rate (no productive hours) or no making time leaves the cost
     undefined; nothing can be priced then, and step 3 has to say why. */
  const costReady = Number.isFinite(cost) && cost > 0;

  const roundedPrice = roundQuizPrice(
    suggested,
    rounding === "custom" ? "original" : rounding,
  );
  const chosenPrice =
    rounding === "custom" ? toNumber(typedPrice) : roundedPrice;
  const chosenInput =
    rounding === "custom" ? typedPrice : asInputValue(roundedPrice);

  const chosenIsLoss = cost > 0 && chosenPrice < cost;

  /* Step 2 needs a real cost, not just a cost field: `quizCost` returns `NaN`
     until there is an hourly rate and a making time. */
  const canContinue = step === 0 ? hasHourlyRate : costReady;

  /** Any edit to a step 1 answer is remembered for the next opening. */
  const updateLabour = (patch: Partial<LabourAnswers>) => {
    const next = { ...labour, ...patch };
    setLabour(next);
    writeLabourAnswers(next);
  };

  const openQuiz = () => {
    setLabour(readLabourAnswers());
    setStep(0);
    setOpen(true);
  };

  const close = () => setOpen(false);

  return (
    <>
      <button
        type="button"
        onClick={openQuiz}
        className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-rose-200/70 dark:border-rose-500/30 bg-rose-50/60 dark:bg-rose-500/10 px-2.5 py-0.5 text-[10px] font-semibold text-rose-600 dark:text-rose-400 transition-colors hover:border-rose-300 dark:hover:border-rose-500/40 hover:bg-rose-50 dark:hover:bg-rose-500/10"
      >
        <Wand2 className="h-3 w-3" />
        {label ?? t("suggestPrice")}
      </button>

      <StudioModal
        open={open}
        onClose={close}
        title={t("title")}
        subtitle={t(SUBTITLE_KEYS[step] as "subtitle1")}
        footer={
          <>
            {step === 0 ? (
              <button
                type="button"
                onClick={close}
                className="cursor-pointer rounded-full border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 px-4 py-1.5 text-xs font-semibold text-stone-600 dark:text-stone-300 transition-colors hover:bg-stone-50 dark:hover:bg-stone-800/60"
              >
                {t("cancel")}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setStep(step - 1)}
                className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 px-4 py-1.5 text-xs font-semibold text-stone-600 dark:text-stone-300 transition-colors hover:bg-stone-50 dark:hover:bg-stone-800/60"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                {t("back")}
              </button>
            )}

            {step < 2 ? (
              <button
                type="button"
                onClick={() => setStep(step + 1)}
                disabled={!canContinue}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-rose-500 px-4 py-1.5 text-xs font-semibold text-white shadow-sm shadow-rose-500/25 transition-colors hover:bg-rose-600 disabled:cursor-not-allowed disabled:opacity-40"
              >
                {t("next")}
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            ) : (
              <button
                type="button"
                disabled={!(chosenPrice > 0) || chosenIsLoss}
                onClick={() => {
                  onUse(Math.round(chosenPrice * 100) / 100);
                  close();
                }}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-rose-500 px-4 py-1.5 text-xs font-semibold text-white shadow-sm shadow-rose-500/25 transition-colors hover:bg-rose-600 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Sparkles className="h-3.5 w-3.5" />
                {t("use", { price: money(chosenPrice) })}
              </button>
            )}
          </>
        }
      >
        {step === 0 && (
          <div className="space-y-3">
            <QuizField
              label={t("salaryLabel")}
              hint={t("salaryHint")}
            >
              <input
                inputMode="decimal"
                value={monthlySalary}
                onChange={(e) =>
                  updateLabour({ monthlySalary: e.target.value })
                }
                className={inputClass()}
              />
            </QuizField>

            <div className="grid grid-cols-2 gap-3">
              <QuizField label={t("hoursLabel")}>
                <input
                  inputMode="decimal"
                  value={hoursPerDay}
                  onChange={(e) => updateLabour({ hoursPerDay: e.target.value })}
                  className={inputClass()}
                />
              </QuizField>
              <QuizField
                label={t("daysLabel")}
                hint={t("daysHint", { max: MAX_DAYS_PER_MONTH })}
              >
                <input
                  inputMode="numeric"
                  value={daysPerMonth}
                  onChange={(e) =>
                    updateLabour({
                      daysPerMonth: clampDaysPerMonth(e.target.value),
                    })
                  }
                  maxLength={2}
                  className={inputClass()}
                />
              </QuizField>
            </div>

            <div className="rounded-2xl border border-rose-100 dark:border-rose-500/20 bg-rose-50/60 dark:bg-rose-500/10 px-4 py-3">
              <div className="flex flex-wrap items-end justify-between gap-2">
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-widest text-rose-500 dark:text-rose-400">
                    {t("hourlyRate")}
                  </p>
                  <p className="mt-0.5 text-2xl font-semibold tabular-nums text-stone-900 dark:text-stone-100">
                    {hasHourlyRate ? money(rate) : "—"}
                    <span className="text-sm font-normal text-stone-500 dark:text-stone-400">
                      {" "}
                      {t("perHour")}
                    </span>
                  </p>
                </div>
                <p className="text-right text-[10px] leading-tight text-stone-500 dark:text-stone-400">
                  {t("productiveHours", { hours: productiveHours })}
                  <br />
                  {t("perMonth")}
                </p>
              </div>
            </div>
          </div>
        )}

        {step === 1 && (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <QuizField label={t("materialLabel")}>
                <input
                  inputMode="decimal"
                  value={materialCost}
                  onChange={(e) => setMaterialCost(e.target.value)}
                  className={inputClass()}
                />
              </QuizField>
              <QuizField label={t("makingLabel")}>
                <div className="flex items-center gap-1.5">
                  <input
                    inputMode="decimal"
                    value={makingTime}
                    onChange={(e) => setMakingTime(e.target.value)}
                    className={inputClass()}
                  />
                  {/* Same shared input styling, and the select is told to match
                      the text field next to it line for line: an input's line
                      box comes from `text-sm`, while a select would take it
                      from its own font. Deleting the native arrow and drawing
                      it as a background image is what lets `appearance-none`
                      drop the platform chevron without losing the affordance.
                      Only the width is fixed. */}
                  <div className="w-20 shrink-0">
                    <select
                      value={timeUnit}
                      onChange={(e) =>
                        changeTimeUnit(e.target.value as TimeUnit)
                      }
                      aria-label={t("timeUnit")}
                      className={`${inputClass(false)} cursor-pointer appearance-none pr-7 pl-3 text-sm leading-5`}
                      style={{
                        backgroundImage: TIME_UNIT_CHEVRON,
                        backgroundPosition: "right 0.6rem center",
                        backgroundRepeat: "no-repeat",
                        backgroundSize: "0.7rem",
                      }}
                    >
                      <option value="min">{t("unitMin")}</option>
                      <option value="hr">{t("unitHr")}</option>
                    </select>
                  </div>
                </div>
              </QuizField>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <QuizField label={t("packagingLabel")}>
                <input
                  inputMode="decimal"
                  value={packagingCost}
                  onChange={(e) => setPackagingCost(e.target.value)}
                  className={inputClass()}
                />
              </QuizField>
              <QuizField
                label={t("marginLabel")}
                hint={t("marginHint", {
                  min: QUIZ_MARGIN_PERCENT.min,
                  max: QUIZ_MARGIN_PERCENT.max,
                })}
              >
                <input
                  inputMode="text"
                  value={marginPercent}
                  onChange={(e) => setMarginPercent(e.target.value)}
                  aria-invalid={isLoss}
                  className={`${inputClass()} ${
                    isLoss ? "border-rose-300 dark:border-rose-500/40 text-rose-700 dark:text-rose-300" : ""
                  }`}
                />
              </QuizField>
            </div>

            <div className="rounded-2xl border border-stone-200 dark:border-stone-700 bg-stone-50/70 dark:bg-stone-800/70 px-4 py-3 text-sm">
              <div className="flex items-baseline justify-between gap-3">
                <span className="text-[11px] text-stone-500 dark:text-stone-400">
                  {t("costPerPiece")}
                </span>
                <span className="font-semibold tabular-nums text-stone-900 dark:text-stone-100">
                  {money(cost)}
                </span>
              </div>
              <div className="mt-1 flex items-baseline justify-between gap-3">
                <span className="text-[11px] text-stone-500 dark:text-stone-400">
                  {t("priceAtHourly", { rate: money(rate) })}
                </span>
                <span className="font-semibold tabular-nums text-stone-900 dark:text-stone-100">
                  {money(suggested)}
                </span>
              </div>
              {isLoss && (
                <p className="mt-2 rounded-xl border border-rose-200 dark:border-rose-500/30 bg-white/70 dark:bg-stone-900/70 px-2.5 py-1.5 text-[11px] leading-relaxed text-rose-700 dark:text-rose-300">
                  {t("lossWarning", {
                    loss: money(Math.abs(breakdown.profitPerPiece)),
                  })}
                </p>
              )}
              {!Number.isFinite(cost) && (
                <p className="mt-2 text-[11px] leading-relaxed text-amber-700 dark:text-amber-300">
                  {t("costIncomplete")}
                </p>
              )}
              {breakdown.marginClamped && (
                <p className="mt-2 text-[11px] leading-relaxed text-amber-700 dark:text-amber-300">
                  {t("marginClamped", {
                    min: QUIZ_MARGIN_PERCENT.min,
                    max: QUIZ_MARGIN_PERCENT.max,
                  })}
                </p>
              )}
            </div>
          </div>
        )}

        {step === 2 && (
          <div className="space-y-3">
            <div className="rounded-2xl border border-rose-100 dark:border-rose-500/20 bg-rose-50/60 dark:bg-rose-500/10 px-4 py-4 text-center">
              <p className="text-[10px] font-semibold uppercase tracking-widest text-rose-500 dark:text-rose-400">
                {t("suggestedPrice")}
              </p>
              <p className="mt-1 text-3xl font-semibold tabular-nums text-stone-900 dark:text-stone-100">
                {money(suggested)}
              </p>
              <p className="mt-0.5 text-[11px] text-stone-500 dark:text-stone-400">
                {t("perPiece")}
              </p>
            </div>

            {!costReady && (
              <div className="space-y-2 rounded-2xl border border-amber-200 dark:border-amber-500/30 bg-amber-50/70 dark:bg-amber-500/10 px-3 py-2.5 text-[11px] leading-relaxed text-amber-800 dark:text-amber-300">
                {!hasHourlyRate ? (
                  <p>{t("rateRequired")}</p>
                ) : (
                  <p>{t("costIncomplete")}</p>
                )}
              </div>
            )}

            <div className="grid grid-cols-3 gap-2">
              {(Object.keys(ROUNDING_KEYS) as QuizRounding[]).map((mode) => {
                const active = rounding === mode;
                const modePrice = roundQuizPrice(suggested, mode);
                /* Flooring a loss-making price makes it worse, so every mode
                   that lands below cost says so instead of looking like a
                   normal choice. */
                const modeIsLoss = cost > 0 && modePrice < cost;

                return (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setRounding(mode)}
                    className={`cursor-pointer rounded-xl border px-3 py-2 text-left transition-colors ${
                      active
                        ? "border-rose-300 dark:border-rose-500/40 bg-rose-50/80 dark:bg-rose-500/10"
                        : "border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 hover:border-rose-200 dark:hover:border-rose-500/30 hover:bg-rose-50/40 dark:hover:bg-rose-500/10"
                    }`}
                  >
                    <span
                      className={`block text-[10px] font-semibold uppercase tracking-wider ${
                        active ? "text-rose-500 dark:text-rose-400" : "text-stone-400 dark:text-stone-500"
                      }`}
                    >
                      {t(ROUNDING_KEYS[mode] as "rounding.floor")}
                    </span>
                    <span className="mt-0.5 block text-sm font-semibold tabular-nums text-stone-900 dark:text-stone-100">
                      {money(modePrice)}
                    </span>
                    {modeIsLoss && (
                      <span className="mt-0.5 block text-[10px] font-medium text-rose-600 dark:text-rose-400">
                        {t("belowCostTag")}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            <QuizField
              label={t("finalPrice")}
              hint={!costReady ? t("costBlocksPrice") : undefined}
            >
              <input
                inputMode="decimal"
                value={chosenInput}
                onChange={(e) => {
                  setRounding("custom");
                  setTypedPrice(e.target.value);
                }}
                aria-invalid={chosenIsLoss}
                className={`${inputClass()} ${
                  chosenIsLoss ? "border-rose-300 dark:border-rose-500/40 text-rose-700 dark:text-rose-300" : ""
                }`}
              />
            </QuizField>

            {chosenIsLoss && (
              <p className="rounded-xl border border-rose-200 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 px-3 py-2 text-[11px] leading-relaxed text-rose-700 dark:text-rose-300">
                {t("lossBlocked", {
                  cost: money(cost),
                })}
              </p>
            )}
          </div>
        )}
      </StudioModal>
    </>
  );
}

function QuizField({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <label className="block">
      <span className="text-[11px] font-semibold uppercase tracking-wider text-stone-500 dark:text-stone-400">
        {label}
      </span>
      <div className="mt-1">{children}</div>
      {hint && (
        <span className="mt-1 block text-[10px] leading-relaxed text-stone-400 dark:text-stone-500">
          {hint}
        </span>
      )}
    </label>
  );
}
