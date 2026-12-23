/** Base input styling used by every form control in the app. */
export const inputBaseClass =
  "w-full rounded-xl border bg-white dark:bg-stone-900 px-3 py-2.5 text-sm text-stone-900 dark:text-stone-100 outline-none transition placeholder:text-stone-400 dark:placeholder:text-stone-500 disabled:cursor-not-allowed disabled:bg-stone-50 dark:disabled:bg-stone-800/60 disabled:text-stone-400 dark:disabled:text-stone-500";

/** Focus + border variants for valid vs invalid states. */
export const inputStateClass = {
  normal:
    "border-stone-200 dark:border-stone-700 focus:border-rose-300 dark:focus:border-rose-500/40 focus:ring-2 focus:ring-rose-100 dark:focus:ring-rose-500/20",
  invalid:
    "border-rose-300 dark:border-rose-500/40 focus:border-rose-400 dark:focus:border-rose-500/50 focus:ring-2 focus:ring-rose-100 dark:focus:ring-rose-500/20",
} as const;

/** Compose the final input class from base + state. */
export function inputClass(invalid = false): string {
  return `${inputBaseClass} ${invalid ? inputStateClass.invalid : inputStateClass.normal}`;
}
