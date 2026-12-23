"use client";

import { CornerDownLeft } from "lucide-react";

import { SEARCH_DEBOUNCE_MS } from "./Hooks/useDebouncedValue";

/* -------------------------------------------------------------------------- */
/*  SearchCountdownButton — the Enter key doubles as a clock                   */
/* -------------------------------------------------------------------------- */

/**
 * The button every search bar ends in. While there is text that has not been
 * searched yet, a ring drains around the arrow for `SEARCH_DEBOUNCE_MS`; when
 * the ring closes, the search runs on its own — the click is an option, never
 * a requirement. Pressing Enter (or clicking) still searches immediately.
 *
 * The drain is a CSS animation rather than React state: only this button
 * paints while it runs, and `animationend` is the exact moment it ends.
 */

const RING_SIZE = 32;
const RING_RADIUS = 14;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

type Props = {
  /** The text being waited on — every change restarts the ring. */
  value: string;
  /** Off when the box already shows what was searched (nothing to run). */
  active: boolean;
  /** Runs once the ring drains. */
  onComplete: () => void;
  /** Screen-reader name for the button, usually "Search". */
  label: string;
  title?: string;
  /** Icon size; the ring itself stays one shared size. */
  size?: number;
  durationMs?: number;
  className?: string;
};

export default function SearchCountdownButton({
  value,
  active,
  onComplete,
  label,
  title,
  size = 15,
  durationMs = SEARCH_DEBOUNCE_MS,
  className = "",
}: Props) {
  const ringStyle = {
    animationDuration: `${durationMs}ms`,
    "--ring-length": RING_CIRCUMFERENCE,
  } as React.CSSProperties;

  return (
    <button
      type="submit"
      aria-label={label}
      title={title}
      className={`inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full text-stone-400 dark:text-stone-500 transition-colors hover:text-rose-600 dark:hover:text-rose-400 focus-visible:ring-2 focus-visible:ring-rose-200 dark:focus-visible:ring-rose-500/30 focus-visible:outline-none ${className}`}
    >
      {/*
       * The arrow carries the ring: the wrapper is the positioning context, so
       * the button itself stays unpositioned and callers can place it
       * absolutely inside their field without a `relative`/`absolute` clash.
       */}
      <span className="relative inline-flex h-4 w-4 items-center justify-center">
        <CornerDownLeft size={size} />

        {active && (
          /* Keyed by the text: a new keystroke remounts the ring, which
             restarts the animation from the top without any timers. */
          <svg
            key={value}
            viewBox={`0 0 ${RING_SIZE} ${RING_SIZE}`}
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 left-1/2 h-8 w-8 -translate-x-1/2 -translate-y-1/2 -rotate-90"
          >
            <circle
              cx={RING_SIZE / 2}
              cy={RING_SIZE / 2}
              r={RING_RADIUS}
              fill="none"
              strokeWidth={1.5}
              className="stroke-rose-100 dark:stroke-rose-500/30"
            />
            <circle
              cx={RING_SIZE / 2}
              cy={RING_SIZE / 2}
              r={RING_RADIUS}
              fill="none"
              strokeWidth={2}
              strokeLinecap="round"
              strokeDasharray={RING_CIRCUMFERENCE}
              className="search-countdown-ring stroke-rose-400"
              style={ringStyle}
              onAnimationEnd={onComplete}
            />
          </svg>
        )}
      </span>
    </button>
  );
}
