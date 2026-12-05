"use client";

import type { CSSProperties } from "react";

/** Three full 0–9 cycles, so a wheel can spin two whole turns and still land. */
const SLOT_DIGITS = Array.from({ length: 30 }, (_, index) => index % 10);

type SlotNumberProps = {
  /** The number to show. Digits are split into their own wheels. */
  value: number;
  /**
   * Run the slot animation. The landing page turns this on only when the
   * live API has actually changed the number, so the first paint stays calm.
   */
  animate?: boolean;
  /** Rendered after the last digit (`+` for "120+"). */
  suffix?: string;
  className?: string;
};

/**
 * A number whose digits roll like a slot machine when it changes.
 *
 * Every digit is a vertical strip of three 0–9 cycles. On an update the strip
 * starts at the first cycle and travels to the matching digit in the third,
 * always forward, then stops. The visible reels are hidden from assistive
 * technology; the real number is exposed once as screen-reader text.
 */
export default function SlotNumber({
  value,
  animate = false,
  suffix = "",
  className = "",
}: SlotNumberProps) {
  const whole = Math.max(0, Math.trunc(value));
  const digits = String(whole)
    .split("")
    .map((digit) => Number(digit));

  return (
    <span
      className={`inline-flex items-center leading-none tabular-nums ${className}`}
    >
      <span className="sr-only">{`${whole}${suffix}`}</span>
      <span aria-hidden className="inline-flex items-center">
        {digits.map((digit, index) => (
          <SlotDigit
            key={`${digits.length}-${index}-${digit}-${animate}`}
            digit={digit}
            animate={animate}
            delayMs={index * 70}
          />
        ))}
        {suffix ? (
          <span
            aria-hidden
            data-suffix={suffix}
            className="slot-suffix"
          />
        ) : null}
      </span>
    </span>
  );
}

function SlotDigit({
  digit,
  animate,
  delayMs,
}: {
  digit: number;
  animate: boolean;
  delayMs: number;
}) {
  /* The strip's third cycle starts at index 20, so that is where it stops. */
  const target = -(20 + digit);

  return (
    <span className="relative inline-block h-[1em] w-[0.62em] overflow-hidden">
      <span
        aria-hidden
        className={`absolute inset-x-0 top-0 flex flex-col ${
          animate ? "animate-slot-roll motion-reduce:animate-none" : ""
        }`}
        style={
          {
            transform: `translateY(${target}em)`,
            animationDelay: `${delayMs}ms`,
            "--slot-to": target,
          } as CSSProperties
        }
      >
        {SLOT_DIGITS.map((slot, index) => (
          <span
            key={index}
            data-digit={slot}
            className="slot-cell flex h-[1em] w-full items-center justify-center leading-none"
          />
        ))}
      </span>
    </span>
  );
}
