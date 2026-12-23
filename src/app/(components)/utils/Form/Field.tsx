"use client";

import {
  cloneElement,
  isValidElement,
  useId,
  type ReactElement,
  type ReactNode,
} from "react";

type FieldProps = {
  label: string;
  error?: string | null;
  hint?: ReactNode;
  action?: ReactNode;
  /**
   * Fixed text drawn inside the control, like the leading "/" of a slug. The
   * control keeps its own id and ARIA wiring — the wrapper only paints the
   * prefix, so the label still focuses the input.
   */
  prefix?: ReactNode;
  required?: boolean;
  children: ReactElement<{
    id?: string;
    "aria-invalid"?: boolean;
    "aria-describedby"?: string;
  }>;
  className?: string;
};

export default function Field({
  label,
  error,
  hint,
  action,
  prefix,
  required,
  children,
  className = "",
}: FieldProps) {
  const id = useId();
  const errorId = `${id}-error`;
  const hintId = `${id}-hint`;
  const describedBy = error ? errorId : hint ? hintId : undefined;

  // Only DOM-safe props are injected here. A non-DOM `invalid` prop would be
  // forwarded straight to the element by controls that do not consume it
  // (e.g. a plain <select>), which React rejects. The shared input components
  // read `aria-invalid` instead.
  const child = isValidElement(children)
    ? cloneElement(children, {
        id,
        "aria-invalid": Boolean(error),
        "aria-describedby": describedBy,
      })
    : children;

  return (
    <div className={`block ${className}`}>
      <div className="mb-1 flex items-baseline justify-between gap-2">
        <label
          htmlFor={id}
          className="block text-xs font-semibold tracking-wider text-stone-700 dark:text-stone-200 uppercase"
        >
          {label}
          {required && (
            <span aria-hidden className="ml-0.5 text-rose-500 dark:text-rose-400">
              *
            </span>
          )}
        </label>
        {action}
      </div>

      {prefix ? (
        <div className="relative">
          <span
            aria-hidden
            className="pointer-events-none absolute inset-y-0 left-3 flex items-center font-mono text-sm text-stone-400 dark:text-stone-500 select-none"
          >
            {prefix}
          </span>
          {child}
        </div>
      ) : (
        child
      )}

      {error ? (
        <p id={errorId} role="alert" className="mt-1 text-xs text-rose-600 dark:text-rose-400">
          {error}
        </p>
      ) : hint ? (
        <p id={hintId} className="mt-1 text-xs text-stone-500 dark:text-stone-400">
          {hint}
        </p>
      ) : null}
    </div>
  );
}
