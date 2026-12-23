"use client";

import { useEffect } from "react";
import { createPortal } from "react-dom";
import { AlertTriangle, Loader2 } from "lucide-react";

type Props = {
  open: boolean;
  title: string;
  description?: React.ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: "danger" | "neutral";
  loading?: boolean;
  /** Hide the warning icon and title row; `title` stays as the aria-label. */
  hideHeader?: boolean;
  onConfirm: () => void;
  onClose: () => void;
};

/**
 * Shared confirmation panel. Use this instead of `window.confirm` for
 * destructive actions (deleting a variant, unlinking a shared photo, …).
 *
 * Rendered through a portal onto `document.body`: a dialog opened from
 * inside `StudioModal` (or any wrapper that makes its own stacking
 * context) would otherwise sit under that modal no matter its z-index.
 * As a direct child of the body at `z-80` it stays above every in-page
 * overlay; only `PhotoViewer` (`z-90`) sits higher.
 */
export default function ConfirmDialog(props: Props) {
  const { open, loading, onClose } = props;

  useEffect(() => {
    if (!open) return;

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !loading) onClose();
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, loading, onClose]);

  /* The portal target only exists in the browser; during SSR there is nothing
     to render anyway, since a dialog is only ever opened from a click. */
  if (!open || typeof document === "undefined") return null;

  return createPortal(<ConfirmDialogPanel {...props} />, document.body);
}

/**
 * The markup. Split from the wrapper so the portal logic above stays three
 * lines and the panel reads like a normal component.
 */
function ConfirmDialogPanel({
  title,
  description,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  tone = "danger",
  loading = false,
  hideHeader = false,
  onConfirm,
  onClose,
}: Props) {
  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-label={title}
      className="fixed inset-0 z-80 flex items-center justify-center bg-stone-900/25 p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !loading) onClose();
      }}
    >
      <div className="w-full max-w-md rounded-3xl bg-white dark:bg-stone-900 p-5 shadow-2xl shadow-stone-900/20 ring-1 ring-stone-200 dark:ring-stone-700 sm:p-6">
        {hideHeader ? (
          description && (
            <div className="text-xs leading-relaxed text-stone-500 dark:text-stone-400">
              {description}
            </div>
          )
        ) : (
          <div className="flex items-start gap-3">
            <span
              className={`mt-0.5 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${
                tone === "danger"
                  ? "bg-rose-50 dark:bg-rose-500/10 text-rose-600 dark:text-rose-400"
                  : "bg-stone-100 dark:bg-stone-800 text-stone-600 dark:text-stone-300"
              }`}
            >
              <AlertTriangle className="h-4 w-4" />
            </span>

            <div className="min-w-0 flex-1">
              <h2 className="text-base font-semibold text-stone-900 dark:text-stone-100">
                {title}
              </h2>
              {description && (
                <div className="mt-1 text-xs leading-relaxed text-stone-500 dark:text-stone-400">
                  {description}
                </div>
              )}
            </div>
          </div>
        )}

        <div className="mt-5 flex flex-wrap items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            disabled={loading}
            className="cursor-pointer rounded-full border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 px-4 py-1.5 text-xs font-semibold text-stone-600 dark:text-stone-300 transition-colors hover:bg-stone-50 dark:hover:bg-stone-800/60 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={loading}
            className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-semibold text-white shadow-sm transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
              tone === "danger"
                ? "bg-rose-500 shadow-rose-500/25 hover:bg-rose-600"
                : "bg-stone-800 dark:bg-stone-700 shadow-stone-900/20 hover:bg-stone-900 dark:hover:bg-stone-600"
            }`}
          >
            {loading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
