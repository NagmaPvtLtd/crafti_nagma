"use client";

import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type Ref,
} from "react";

type AnimatedCountProps = {
  /** The number to land on. */
  value: number;
  /**
   * Run the count-up when `value` changes. Callers turn this on only once the
   * live API has supplied its count. Until then (even if `pending` is not
   * passed) the odometer starts its slow roll from the page's first paint, not
   * when the request is dispatched; this flag alone triggers the speed-up.
   */
  animate?: boolean;
  /**
   * The value has not arrived yet. Instead of a spinner the display slowly
   * creeps up like an odometer towards `pendingCap` (100 by default) over
   * `pendingDurationMs`, and rests there only if the value is still missing.
   * The default roll is rendered in the server HTML and driven by CSS, so it
   * starts on the page's first paint — before hydration and without waiting
   * for any request to be sent. If the real data arrives mid-creep, the figure
   * speeds up from whatever number is on screen straight to the final count,
   * never pausing at the cap first.
   */
  pending?: boolean;
  /** Rendered right after the number (`+` for "120+"). */
  suffix?: string;
  className?: string;
  /** How long the count-up takes once the value arrives, in milliseconds. */
  durationMs?: number;
  /** How long the slow pending roll-up to `pendingCap` takes, in milliseconds. */
  pendingDurationMs?: number;
  /** Where the pending roll-up stops, so it never runs past 100. */
  pendingCap?: number;
};

/**
 * Ease-out quadratic: picks up visibly faster than the pending creep when the
 * real value arrives, then eases into the final digit instead of snapping.
 * `t` is 0–1 progress through the run.
 */
function easeOutQuad(t: number): number {
  return 1 - (1 - t) * (1 - t);
}

function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || !window.matchMedia) return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/**
 * One digit column of the odometer. The current digit sits in a 1em window and
 * the next digit waits directly below; `roll` (0–1) slides the strip up by one
 * digit cell (1em), so the current digit physically turns into the next one
 * instead of snapping. The strip is two cells (2em) tall, which is why the
 * offset is in `em` rather than a percentage of the strip's own height.
 */
function OdometerDigit({ digit, roll }: { digit: number; roll: number }) {
  const next = (digit + 1) % 10;
  const shift = Math.min(1, Math.max(0, roll));

  return (
    <span className="inline-flex h-[1em] overflow-hidden align-bottom leading-none tabular-nums">
      <span
        className="flex flex-col will-change-transform"
        style={{ transform: `translateY(-${shift}em)` }}
      >
        <span className="flex h-[1em] w-[1ch] shrink-0 items-center justify-center">
          {digit}
        </span>
        <span className="flex h-[1em] w-[1ch] shrink-0 items-center justify-center">
          {next}
        </span>
      </span>
    </span>
  );
}

/**
 * How far a wheel at `10 ** power` is between its current and next digit.
 *
 * A real odometer wheel sits square on a digit and only turns as the lower
 * digits carry into the next one: the units wheel turns through the whole unit
 * (`…8 → …9`), the tens wheel only while the units pass `9 → 0`, the hundreds
 * only while the lower two pass `99 → 100`, and so on. Outside that carry the
 * wheel is exactly aligned, so higher digits never hang half-rolled between
 * two numbers (which is what made 168 read as a broken 278).
 */
function columnRoll(value: number, power: number): number {
  const divisor = 10 ** power;
  const lower = value - Math.floor(value / divisor) * divisor;
  return lower > divisor - 1 ? lower - (divisor - 1) : 0;
}

/**
 * Rolling digit columns for the duration of an animation, left to right.
 * `widthBasis` reserves enough columns for the number the run is heading to,
 * so the figure keeps its width instead of growing sideways as it passes
 * 9 → 10 → 100. Leading columns are invisible, not zeroes.
 */
function Odometer({
  value,
  widthBasis,
}: {
  value: number;
  widthBasis: number;
}) {
  const clamped = Math.max(0, value);
  const widest = Math.max(Math.ceil(clamped), Math.trunc(widthBasis));
  const count = Math.max(1, String(widest).length);
  const visibleCount = Math.max(
    1,
    String(Math.ceil(clamped - 0.0001)).length,
  );
  const columns: {
    digit: number;
    roll: number;
    key: number;
    hidden: boolean;
  }[] = [];

  for (let power = count - 1; power >= 0; power -= 1) {
    const divisor = 10 ** power;
    const digit = Math.floor(clamped / divisor) % 10;
    const roll = columnRoll(clamped, power);
    columns.push({ digit, roll, key: power, hidden: power >= visibleCount });
  }

  return (
    <span className="inline-flex items-end leading-none tabular-nums">
      {columns.map(({ digit, roll, key, hidden }) => (
        <span
          key={key}
          className={hidden ? "opacity-0" : undefined}
          aria-hidden={hidden || undefined}
        >
          <OdometerDigit digit={digit} roll={roll} />
        </span>
      ))}
    </span>
  );
}

const PENDING_DIGITS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 0];
const PENDING_HUNDREDS = [0, 1];

/**
 * First-paint placeholder roll (0 → 100) in pure CSS. The server renders it
 * straight into the HTML, so the animation starts as soon as the browser paints
 * the page — before hydration and with zero dependency on when any API request
 * is dispatched. JS reads the clock animation's progress when the data arrives
 * and hands the current value straight over to the rAF count-up.
 *
 * The per-wheel keyframes mirror `columnRoll`: units spins once per 10 units
 * (10 iterations), tens rolls only during each carry, hundreds only across
 * 99 → 100. Visibility of tens/hundreds matches the odometer's leading columns.
 */
const PENDING_ODOMETER_CSS = `
@keyframes odometer-pending-clock {
  from { opacity: 0.9999; }
  to { opacity: 1; }
}
@keyframes odometer-pending-units {
  from { transform: translateY(0em); }
  to { transform: translateY(-10em); }
}
@keyframes odometer-pending-tens {
  0%, 9% { transform: translateY(0em); }
  10%, 19% { transform: translateY(-1em); }
  20%, 29% { transform: translateY(-2em); }
  30%, 39% { transform: translateY(-3em); }
  40%, 49% { transform: translateY(-4em); }
  50%, 59% { transform: translateY(-5em); }
  60%, 69% { transform: translateY(-6em); }
  70%, 79% { transform: translateY(-7em); }
  80%, 89% { transform: translateY(-8em); }
  90%, 99% { transform: translateY(-9em); }
  100% { transform: translateY(-10em); }
}
@keyframes odometer-pending-hundreds {
  0%, 99% { transform: translateY(0em); }
  100% { transform: translateY(-1em); }
}
@keyframes odometer-pending-tens-in {
  0%, 8.99% { opacity: 0; }
  9%, 100% { opacity: 1; }
}
@keyframes odometer-pending-hundreds-in {
  0%, 98.99% { opacity: 0; }
  99%, 100% { opacity: 1; }
}
.odometer-pending {
  animation: odometer-pending-clock var(--odometer-pending-ms, 6000ms) linear both;
}
.odometer-pending-column {
  display: inline-flex;
  height: 1em;
  width: 1ch;
  flex-shrink: 0;
  overflow: hidden;
  align-items: flex-start;
  justify-content: center;
}
.odometer-pending-strip {
  display: flex;
  flex-direction: column;
  will-change: transform;
  animation-duration: var(--odometer-pending-ms, 6000ms);
  animation-timing-function: linear;
  animation-fill-mode: both;
}
.odometer-pending-cell {
  display: flex;
  height: 1em;
  width: 1ch;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
}
.odometer-pending-tens-col {
  opacity: 0;
  animation: odometer-pending-tens-in var(--odometer-pending-ms, 6000ms) linear both;
}
.odometer-pending-hundreds-col {
  opacity: 0;
  animation: odometer-pending-hundreds-in var(--odometer-pending-ms, 6000ms) linear both;
}
.odometer-pending-units-strip {
  animation-name: odometer-pending-units;
  animation-duration: var(--odometer-pending-unit-ms, 600ms);
  animation-iteration-count: 10;
}
.odometer-pending-tens-strip {
  animation-name: odometer-pending-tens;
}
.odometer-pending-hundreds-strip {
  animation-name: odometer-pending-hundreds;
}
@media (prefers-reduced-motion: reduce) {
  .odometer-pending,
  .odometer-pending * {
    animation: none !important;
  }
}
`;

function CssPendingOdometer({
  durationMs,
  rootRef,
}: {
  durationMs: number;
  rootRef: Ref<HTMLSpanElement>;
}) {
  return (
    <>
      <style dangerouslySetInnerHTML={{ __html: PENDING_ODOMETER_CSS }} />
      <span
        ref={rootRef}
        aria-hidden
        className="odometer-pending inline-flex items-end leading-none tabular-nums"
        style={
          {
            "--odometer-pending-ms": `${durationMs}ms`,
            "--odometer-pending-unit-ms": `${durationMs / 10}ms`,
          } as CSSProperties
        }
      >
        <span className="odometer-pending-column odometer-pending-hundreds-col">
          <span className="odometer-pending-strip odometer-pending-hundreds-strip">
            {PENDING_HUNDREDS.map((digit, index) => (
              <span key={index} className="odometer-pending-cell">
                {digit}
              </span>
            ))}
          </span>
        </span>
        <span className="odometer-pending-column odometer-pending-tens-col">
          <span className="odometer-pending-strip odometer-pending-tens-strip">
            {PENDING_DIGITS.map((digit, index) => (
              <span key={index} className="odometer-pending-cell">
                {digit}
              </span>
            ))}
          </span>
        </span>
        <span className="odometer-pending-column">
          <span className="odometer-pending-strip odometer-pending-units-strip">
            {PENDING_DIGITS.map((digit, index) => (
              <span key={index} className="odometer-pending-cell">
                {digit}
              </span>
            ))}
          </span>
        </span>
      </span>
    </>
  );
}

/**
 * Where the CSS pending roll currently is, 0–1. Reads the clock animation on
 * the root (no animation under reduced motion / before first style resolve →
 * 0). Falls back to `currentTime / duration` if computed progress is missing.
 */
function readPendingProgress(
  root: HTMLElement | null,
  fallbackDurationMs: number,
): number {
  if (!root || typeof root.getAnimations !== "function") return 0;
  const animation = root.getAnimations()[0];
  if (!animation) return 0;
  const timing = animation.effect?.getComputedTiming();
  if (timing && typeof timing.progress === "number") {
    return Math.min(1, Math.max(0, timing.progress));
  }
  const currentTime =
    typeof animation.currentTime === "number" ? animation.currentTime : 0;
  const duration =
    timing && typeof timing.duration === "number"
      ? timing.duration
      : fallbackDurationMs;
  if (duration <= 0) return 1;
  return Math.min(1, Math.max(0, currentTime / duration));
}

/**
 * The number at rest: plain, fully aligned digits with no wheel offsets and no
 * reserved leading columns. The odometer only exists while a run is moving.
 */
function StaticNumber({ value }: { value: number }) {
  const shown = Math.max(0, Math.round(value));

  return (
    <span className="inline-flex items-end leading-none tabular-nums">
      {String(shown)
        .split("")
        .map((digit, index) => (
          <span
            key={index}
            className="flex h-[1em] w-[1ch] shrink-0 items-center justify-center"
          >
            {digit}
          </span>
        ))}
    </span>
  );
}

/**
 * A number that rolls up to its new value like a vehicle odometer, then sits
 * as a normal static number once the run finishes.
 *
 * Two runs share one continuous float value:
 *
 * - **Waiting** (`pending`, or simply `animate` still false) — no spinner: the
 *   odometer starts creeping slowly and steadily from 0 up to `pendingCap`
 *   (100 by default) from the page's very first paint, independent of
 *   hydration and of when the API request is sent. The default 0 → 100 roll is
 *   rendered into the server HTML and driven by pure CSS; other caps fall back
 *   to the equivalent JS roll. It takes `pendingDurationMs` (6000 ms by
 *   default) to reach the cap, so the figure visibly works its way up instead
 *   of jumping or rushing ahead, and rests there as plain digits only if the
 *   real value is still missing. `animate` turning true (actual data landed)
 *   is the only thing that switches to the fast roll.
 * - **Arriving** — the real value lands and the roll immediately speeds up
 *   from whatever number is on screen (wherever the pending creep had reached)
 *   to the target over `durationMs` (2000 ms by default) on an **ease-out
 *   quadratic** curve: faster than the creep, then easing into the final digit.
 *   It never pauses at the pending cap first: the creep simply becomes the
 *   start of the real count-up, so the two read as one continuous motion. When
 *   it lands, the odometer columns are replaced by the settled number, crisp
 *   and aligned.
 *
 * Every digit is its own odometer column: while the fractional part moves, the
 * digit slides up into the next one instead of jumping from whole number to
 * whole number. Reduced-motion users see the target immediately (and the
 * pending run does not move); assistive technology always reads the final value
 * once, never the intermediate frames.
 */
export default function AnimatedCount({
  value,
  animate = false,
  pending = false,
  suffix = "",
  className = "",
  durationMs = 2000,
  pendingDurationMs = 6000,
  pendingCap = 100,
}: AnimatedCountProps) {
  const target = Math.max(0, Math.trunc(value));
  const cap = Math.max(0, Math.trunc(pendingCap));
  /* Still waiting for the real figure: either the caller says so, or the
     count-up has not been switched on yet. The slow roll therefore starts on
     page load (mount), not when any request is dispatched. */
  const waiting = pending || !animate;
  /* Standard 0 → 100 page-load roll is rendered and driven by CSS from the
     very first paint (SSR HTML included), so it never waits for hydration or
     for the API request to be sent. Any other cap falls back to the JS roll. */
  const [cssPending, setCssPending] = useState(waiting && cap === 100);
  const cssPendingRef = useRef<HTMLSpanElement>(null);
  /* Nothing to animate on the first paint: show what we were given. */
  const [display, setDisplay] = useState(target);
  const [animating, setAnimating] = useState(false);
  const displayRef = useRef(target);

  /* Data has arrived while the CSS roll is still on screen: on the handoff
     frame, read exactly how far the CSS odometer got and switch to the JS
     wheels starting from that number, so the speed-up continues seamlessly
     from the visible digit. Updates happen in the frame callback so the
     effect never cascades a render synchronously. */
  useEffect(() => {
    if (!cssPending || waiting) return;
    const id = requestAnimationFrame(() => {
      const reduced = prefersReducedMotion();
      setCssPending(false);

      if (reduced) {
        displayRef.current = target;
        setDisplay(target);
        setAnimating(false);
        return;
      }

      const progress =
        pendingDurationMs <= 0
          ? 1
          : readPendingProgress(cssPendingRef.current, pendingDurationMs);
      const measured = cap * progress;
      displayRef.current = measured;
      setDisplay(measured);
      setAnimating(Math.abs(measured - target) >= 0.0001);
    });
    return () => cancelAnimationFrame(id);
  }, [cssPending, waiting, cap, pendingDurationMs, target]);

  useEffect(() => {
    /* While the CSS boot roll is on screen it owns the animation. */
    if (cssPending) return;
    const from = displayRef.current;
    const reduced = prefersReducedMotion();

    /* Waiting: creep slowly and steadily from the current number up to the
       pending cap, then rest there only while the real figure is missing.
       This starts on mount (page load) with no dependency on the API request
       lifecycle. The ref follows every frame, so if actual data arrives
       mid-creep the arriving run starts exactly where this one stopped. State
       updates stay inside the frame callback so the effect never cascades a
       render synchronously. */
    if (waiting) {
      if (reduced || Math.abs(from - cap) < 0.0001) {
        const id = requestAnimationFrame(() => setAnimating(false));
        return () => cancelAnimationFrame(id);
      }

      let frame = 0;
      let startedAt: number | null = null;

      const step = (now: number) => {
        if (startedAt === null) {
          startedAt = now;
          setAnimating(true);
        }
        const progress =
          pendingDurationMs <= 0
            ? 1
            : Math.min(1, (now - startedAt) / pendingDurationMs);

        if (progress >= 1) {
          displayRef.current = cap;
          setDisplay(cap);
          setAnimating(false);
          return;
        }

        const next = from + (cap - from) * progress;
        displayRef.current = next;
        setDisplay(next);
        frame = requestAnimationFrame(step);
      };

      frame = requestAnimationFrame(step);
      return () => cancelAnimationFrame(frame);
    }

    /* Already there: nothing to roll, just make sure no wheel is left spinning
       (e.g. the API returned the exact number the pending run had reached). */
    if (Math.abs(from - target) < 0.0001) {
      const id = requestAnimationFrame(() => {
        if (displayRef.current !== target) {
          displayRef.current = target;
          setDisplay(target);
        }
        setAnimating(false);
      });
      return () => cancelAnimationFrame(id);
    }

    /* Arriving without animation (or reduced motion): land on the target on
       the next frame, never synchronously from the effect body. Here
       `animate` is true, so this only covers reduced-motion users. */
    if (reduced) {
      const id = requestAnimationFrame(() => {
        displayRef.current = target;
        setDisplay(target);
        setAnimating(false);
      });
      return () => cancelAnimationFrame(id);
    }

    /* Arriving: speed up from the number on screen straight to the real one. */
    let frame = 0;
    let startedAt: number | null = null;

    const step = (now: number) => {
      if (startedAt === null) {
        startedAt = now;
        setAnimating(true);
      }
      const progress =
        durationMs <= 0 ? 1 : Math.min(1, (now - startedAt) / durationMs);

      if (progress >= 1) {
        displayRef.current = target;
        setDisplay(target);
        setAnimating(false);
        return;
      }

      const next = from + (target - from) * easeOutQuad(progress);
      /* The ref follows every frame, so an interrupted run resumes from the
         number on screen rather than from the one it started at. */
      displayRef.current = next;
      setDisplay(next);
      frame = requestAnimationFrame(step);
    };

    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [cssPending, waiting, target, cap, pendingDurationMs, durationMs]);

  /* Reserve width for the number the current run is heading to (the pending
     cap while waiting, the real target while arriving) so the inline layout
     does not shift sideways mid-animation. */
  const widthBasis = waiting
    ? Math.max(cap, Math.ceil(display))
    : Math.max(target, Math.ceil(display));

  return (
    <span className={`inline-block tabular-nums ${className}`}>
      <span className="sr-only">{`${target}${suffix}`}</span>
      <span aria-hidden className="inline-flex items-end">
        {cssPending ? (
          <CssPendingOdometer
            durationMs={pendingDurationMs}
            rootRef={cssPendingRef}
          />
        ) : animating ? (
          <Odometer value={display} widthBasis={widthBasis} />
        ) : (
          <StaticNumber value={display} />
        )}
        {suffix}
      </span>
    </span>
  );
}
