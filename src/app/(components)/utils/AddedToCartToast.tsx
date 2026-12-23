"use client";

import { CheckCircle2 } from "lucide-react";
import toast from "react-hot-toast";

/**
 * The "Added to cart" toast with a View cart button.
 *
 * Both callers pass ready text (so each keeps its own translator) and the
 * action for the button, so this file knows nothing about routing or
 * locales.
 */
export function showAddedToCartToast({
  message,
  viewCartLabel,
  onViewCart,
}: {
  message: string;
  viewCartLabel: string;
  onViewCart: () => void;
}) {
  toast.custom(
    (toastApi) => (
      <div className="flex items-center gap-3 rounded-2xl border border-rose-100 dark:border-rose-500/20 bg-white dark:bg-stone-900 px-4 py-3 shadow-lg shadow-rose-100/50 dark:shadow-black/40">
        <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-500 dark:text-emerald-400" />
        <span className="text-sm font-medium text-stone-800 dark:text-stone-100">{message}</span>
        <button
          type="button"
          onClick={() => {
            toast.dismiss(toastApi.id);
            onViewCart();
          }}
          className="cursor-pointer rounded-full bg-rose-500 px-3 py-1 text-xs font-semibold text-white transition-colors hover:bg-rose-600"
        >
          {viewCartLabel}
        </button>
      </div>
    ),
    { duration: 5000 },
  );
}
