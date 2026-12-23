"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslations } from "next-intl";
import { X } from "lucide-react";

import { formatCurrency } from "../../../utils/Formator/formatCurrency.util";

/* -------------------------------------------------------------------------- */
/*  SearchPriceModal — the phone-sized price filter, one track and two handles */
/* -------------------------------------------------------------------------- */

export type PriceRange = { min: number; max: number };

type Props = {
  open: boolean;
  /** Lowest and highest price the current results allow. */
  bounds: PriceRange;
  /** The filter in force — the whole range when none is set. */
  value: PriceRange;
  onApply: (range: PriceRange) => void;
  onClose: () => void;
};

export default function SearchPriceModal({ open, onClose, ...rest }: Props) {
  useEffect(() => {
    if (!open) return;

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  /* The sheet owns the screen while it is open: nothing scrolls behind it. */
  useEffect(() => {
    if (!open) return;

    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, [open]);

  /* The portal target only exists in the browser, and the sheet is only ever
     opened from a tap — so there is nothing to render during SSR. */
  if (!open || typeof document === "undefined") return null;

  return createPortal(
    <SearchPricePanel {...rest} onClose={onClose} />,
    document.body,
  );
}

/**
 * The sheet itself, mounted fresh on every open so its draft starts from the
 * filter in force without an effect to sync it.
 */
function SearchPricePanel({
  bounds,
  value,
  onApply,
  onClose,
}: Omit<Props, "open">) {
  const t = useTranslations("search");
  const common = useTranslations("common");

  const [draft, setDraft] = useState<PriceRange>(value);

  const trackRef = useRef<HTMLDivElement | null>(null);
  const draggingRef = useRef<"min" | "max" | null>(null);

  const span = Math.max(bounds.max - bounds.min, 1);
  const percentOf = (amount: number) =>
    Math.min(Math.max(((amount - bounds.min) / span) * 100, 0), 100);

  const startPercent = percentOf(draft.min);
  const endPercent = percentOf(draft.max);

  /** The price under the finger, snapped to the rupee. */
  const amountAt = (clientX: number) => {
    const track = trackRef.current;
    if (!track) return bounds.min;

    const rect = track.getBoundingClientRect();
    if (rect.width <= 0) return bounds.min;

    const ratio = Math.min(Math.max((clientX - rect.left) / rect.width, 0), 1);
    return Math.round(bounds.min + ratio * (bounds.max - bounds.min));
  };

  /* Each handle stops at the other one — the range never inverts. */
  const moveHandle = (handle: "min" | "max", next: number) => {
    setDraft((prev) =>
      handle === "min"
        ? {
            min: Math.min(Math.max(next, bounds.min), prev.max),
            max: prev.max,
          }
        : {
            min: prev.min,
            max: Math.max(Math.min(next, bounds.max), prev.min),
          },
    );
  };

  function handlePointerDown(event: React.PointerEvent<HTMLDivElement>) {
    const pressed = amountAt(event.clientX);
    const handle =
      Math.abs(pressed - draft.min) <= Math.abs(pressed - draft.max)
        ? "min"
        : "max";

    draggingRef.current = handle;
    event.currentTarget.setPointerCapture(event.pointerId);
    moveHandle(handle, pressed);
  }

  function handlePointerMove(event: React.PointerEvent<HTMLDivElement>) {
    if (!draggingRef.current) return;
    moveHandle(draggingRef.current, amountAt(event.clientX));
  }

  function handlePointerUp(event: React.PointerEvent<HTMLDivElement>) {
    draggingRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  }

  function handleThumbKeyDown(
    handle: "min" | "max",
    event: React.KeyboardEvent,
  ) {
    const step = event.shiftKey ? Math.max(1, Math.round(span / 10)) : 1;
    const current = handle === "min" ? draft.min : draft.max;
    let next: number;

    switch (event.key) {
      case "ArrowRight":
      case "ArrowUp":
        next = current + step;
        break;
      case "ArrowLeft":
      case "ArrowDown":
        next = current - step;
        break;
      case "Home":
        next = bounds.min;
        break;
      case "End":
        next = bounds.max;
        break;
      default:
        return;
    }

    event.preventDefault();
    moveHandle(handle, next);
  }

  const narrowed = draft.min > bounds.min || draft.max < bounds.max;

  /* Moving reused class lists out of the markup keeps the sheet readable. */
  const thumbClass =
    "absolute top-1/2 h-6 w-6 -translate-x-1/2 -translate-y-1/2 cursor-grab touch-none rounded-full border-2 border-rose-400 dark:border-rose-500/50 bg-white dark:bg-stone-900 shadow-md shadow-rose-500/30 transition-transform hover:scale-110 focus-visible:ring-4 focus-visible:ring-rose-200 dark:focus-visible:ring-rose-500/30 focus-visible:outline-none active:scale-110 active:cursor-grabbing";

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t("priceRangeTitle")}
      className="fixed inset-0 z-80 flex items-center justify-center p-4 bg-white/80 dark:bg-stone-900/80"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-md rounded-3xl bg-white dark:bg-stone-900 p-5 shadow-2xl shadow-stone-900/20 ring-1 ring-stone-200 dark:ring-stone-700 sm:p-6">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-sm font-semibold text-stone-900 dark:text-stone-100">
            {t("priceRangeTitle")}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={common("close")}
            className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full text-stone-400 dark:text-stone-500 transition-colors hover:bg-stone-100 dark:hover:bg-stone-800 hover:text-stone-700 dark:hover:text-stone-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 rounded-2xl border border-rose-100 dark:border-rose-500/20 bg-rose-50/70 dark:bg-rose-500/10 px-4 py-3 text-center">
          <p className="text-lg font-semibold tabular-nums text-stone-900 dark:text-stone-100">
            {formatCurrency(draft.min)}
            <span className="mx-1.5 font-normal text-rose-300">–</span>
            {formatCurrency(draft.max)}
          </p>
        </div>

        <div className="mt-7 px-1">
          <div
            ref={trackRef}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            className="relative h-9 touch-none select-none"
          >
            <div className="absolute inset-x-0 top-1/2 h-1.5 -translate-y-1/2 rounded-full bg-stone-200 dark:bg-stone-700" />
            <div
              className="absolute top-1/2 h-1.5 -translate-y-1/2 rounded-full bg-linear-to-r from-rose-300 dark:from-rose-500/30 via-rose-400 to-rose-500 shadow-[0_0_12px_rgba(244,63,94,0.35)]"
              style={{
                left: `${startPercent}%`,
                right: `${100 - endPercent}%`,
              }}
            />

            {(["min", "max"] as const).map((handle) => {
              const amount = handle === "min" ? draft.min : draft.max;

              return (
                <button
                  key={handle}
                  type="button"
                  role="slider"
                  aria-label={
                    handle === "min" ? t("ariaMinPrice") : t("ariaMaxPrice")
                  }
                  aria-valuemin={handle === "min" ? bounds.min : draft.min}
                  aria-valuemax={handle === "min" ? draft.max : bounds.max}
                  aria-valuenow={amount}
                  aria-valuetext={formatCurrency(amount)}
                  onKeyDown={(event) => handleThumbKeyDown(handle, event)}
                  style={{
                    left: `${handle === "min" ? startPercent : endPercent}%`,
                  }}
                  className={thumbClass}
                >
                  <span className="sr-only">{formatCurrency(amount)}</span>
                </button>
              );
            })}
          </div>

          <div className="mt-1 flex items-center justify-between text-[10px] font-medium tabular-nums text-stone-400 dark:text-stone-500">
            <span>{formatCurrency(bounds.min)}</span>
            <span>{formatCurrency(bounds.max)}</span>
          </div>
        </div>

        <div className="mt-5 flex items-center gap-2">
          {narrowed && (
            <button
              type="button"
              onClick={() => setDraft(bounds)}
              className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 px-4 py-2 text-xs font-semibold text-stone-600 dark:text-stone-300 transition-colors hover:bg-stone-50 dark:hover:bg-stone-800/60"
            >
              {t("reset")}
            </button>
          )}
          <button
            type="button"
            onClick={() => onApply(draft)}
            className="ml-auto inline-flex cursor-pointer items-center justify-center rounded-full bg-rose-500 px-5 py-2 text-xs font-semibold text-white shadow-sm shadow-rose-500/30 transition-colors hover:bg-rose-600"
          >
            {t("apply")}
          </button>
        </div>
      </div>
    </div>
  );
}
