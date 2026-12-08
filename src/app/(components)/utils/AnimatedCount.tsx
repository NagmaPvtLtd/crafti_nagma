"use client";

import { useEffect, useRef, useState } from "react";

type AnimatedCountProps = {
  /** The number to land on. */
  value: number;
  /**
   * Run the count-up when `value` changes. Callers turn this on only once the
   * live API has supplied its count.
   */
  animate?: boolean;
  /**
   * The value has not arrived yet. Instead of a spinner the display counts up
   * its own placeholder — 0 → 1 → 2, one digit at a time, slowly — so the
   * figure is visibly alive while the request is in flight. Whatever it has
   * reached becomes the starting point of the real count-up.
   */
  pending?: boolean;
  /** Rendered right after the number (`+` for "120+"). */
  suffix?: string;
  className?: string;
  /** How long the count-up takes, in milliseconds. */
  durationMs?: number;
  /** How long the placeholder waits between two digits, in milliseconds. */
  pendingStepMs?: number;
  /** Where the placeholder stops counting, so it never outruns the real value. */
  pendingCap?: number;
};

/**
 * Ease-in-out cubic: barely moving at the start, fastest through the middle,
 * and crawling again at the end so the last digit reads as a full stop rather
 * than a jump. `t` is 0–1 progress through the run.
 */
function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || !window.matchMedia) return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/**
 * A whole number that counts up to its new value instead of jumping to it.
 *
 * Two runs share one curve:
 *
 * - **Waiting** (`pending`) — no spinner: the counter walks 0 → 1 → 2 on its
 *   own, one digit every `pendingStepMs` (slow, because it is only saying "still
 *   asking"), and stops at `pendingCap` so it can never overtake the real figure.
 * - **Arriving** — the real value lands and the count continues from the digit
 *   on screen to the target over `durationMs` (2000 ms by default), one whole
 *   step per frame on an **ease-in-out cubic** curve: the same slow crawl out of
 *   the old number, fastest speed through the middle, then a long crawl into the
 *   final digit. No second effect is involved — the placeholder's last digit is
 *   simply where the real run starts, so the two reads as one continuous motion.
 *
 * The visible text is a single `tabular-nums` run, which keeps the line from
 * shifting while the digits change. Reduced-motion users see the target
 * immediately (and the placeholder does not tick); assistive technology always
 * reads the final value once, never the intermediate frames.
 */
export default function AnimatedCount({
  value,
  animate = false,
  pending = false,
  suffix = "",
  className = "",
  durationMs = 2000,
  pendingStepMs = 1100,
  pendingCap = 9,
}: AnimatedCountProps) {
  const target = Math.max(0, Math.trunc(value));
  /* Nothing to animate on the first paint: show what we were given. */
  const [shown, setShown] = useState(target);
  const fromRef = useRef(target);

  /* Waiting: tick the placeholder up one digit at a time. `fromRef` follows it
     so the arriving run starts exactly where the placeholder left off. */
  useEffect(() => {
    if (!pending || prefersReducedMotion()) return;

    const id = setInterval(() => {
      const next = Math.min(fromRef.current + 1, pendingCap);
      if (next === fromRef.current) return;
      fromRef.current = next;
      setShown(next);
    }, pendingStepMs);

    return () => clearInterval(id);
  }, [pending, pendingStepMs, pendingCap]);

  /* Arriving: walk from the number on screen to the real one. */
  useEffect(() => {
    const from = fromRef.current;

    if (from === target) return;

    if (!animate || prefersReducedMotion()) {
      fromRef.current = target;
      /* Scheduled, never synchronous: the jump is still a frame update, and an
         effect body must not cascade a render. */
      const id = requestAnimationFrame(() => setShown(target));
      return () => cancelAnimationFrame(id);
    }

    let frame = 0;
    const start = performance.now();

    const step = (now: number) => {
      const progress = Math.min(1, (now - start) / durationMs);
      const next = Math.round(from + (target - from) * easeInOutCubic(progress));

      /* The ref follows every frame, so an interrupted run resumes from the
         number on screen rather than from the one it started at. */
      fromRef.current = next;
      setShown(next);

      if (progress < 1) frame = requestAnimationFrame(step);
    };

    frame = requestAnimationFrame(step);

    return () => cancelAnimationFrame(frame);
  }, [target, animate, durationMs]);

  return (
    <span className={`inline-block tabular-nums ${className}`}>
      <span className="sr-only">{`${target}${suffix}`}</span>
      <span aria-hidden>{`${shown}${suffix}`}</span>
    </span>
  );
}
