"use client";

import { useEffect, useRef, useState } from "react";

type AnimatedCountProps = {
  /** The number to land on. */
  value: number;
  /**
   * Run the count-up when `value` changes. The landing page turns this on only
   * once the live API has supplied its count, so the first paint stays still at
   * the base figure instead of counting from zero.
   */
  animate?: boolean;
  /** Rendered right after the number (`+` for "120+"). */
  suffix?: string;
  className?: string;
  /** How long the count-up takes, in milliseconds. */
  durationMs?: number;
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
 * The first render shows the value it is given, so the figure is never blank and
 * the server HTML matches the first client paint. When `value` changes and
 * `animate` is on, the display walks from the number currently on screen to the
 * new one over `durationMs`, one whole step per frame, on an ease-in-out curve:
 * it creeps out of the current value, picks up pace through the middle, then
 * slows right down so the final digit looks like it came to rest. The visible
 * text is a single `tabular-nums` run, which keeps the line from shifting while
 * the digits change.
 *
 * Reduced-motion users get the final number immediately. Assistive technology
 * always reads the final value once, never the intermediate frames.
 */
export default function AnimatedCount({
  value,
  animate = false,
  suffix = "",
  className = "",
  durationMs = 2000,
}: AnimatedCountProps) {
  const target = Math.max(0, Math.trunc(value));
  /* Nothing to animate on the first paint: show what we were given. */
  const [shown, setShown] = useState(target);
  const fromRef = useRef(target);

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
