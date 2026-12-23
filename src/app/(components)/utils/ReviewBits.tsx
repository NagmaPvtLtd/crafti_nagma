import { Star } from "lucide-react";

/**
 * Rating pieces shared by the review manager list and a version's review page.
 * Presentation only: no data fetching and no translations.
 */

export function CountBadge({
  children,
  tone,
}: {
  children: React.ReactNode;
  tone: "emerald" | "amber" | "stone";
}) {
  const styles = {
    emerald: "border-emerald-200/70 dark:border-emerald-500/30 bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
    amber: "border-amber-200/70 dark:border-amber-500/30 bg-amber-50 dark:bg-amber-500/10 text-amber-700 dark:text-amber-300",
    stone: "border-stone-200/70 dark:border-stone-700/70 bg-stone-50 dark:bg-stone-800/60 text-stone-500 dark:text-stone-400",
  }[tone];

  return (
    <span
      className={`rounded-full border px-1.5 py-0.5 text-[10px] font-semibold ${styles}`}
    >
      {children}
    </span>
  );
}

export function Stars({
  value,
  size = 14,
  muted = false,
}: {
  value: number;
  size?: number;
  muted?: boolean;
}) {
  const rounded = Math.round(value);
  return (
    <span className="inline-flex items-center gap-0.5" aria-hidden>
      {[1, 2, 3, 4, 5].map((step) => (
        <Star
          key={step}
          style={{ width: size, height: size }}
          className={
            !muted && step <= rounded
              ? "fill-amber-400 text-amber-400"
              : "text-stone-300 dark:text-stone-500"
          }
        />
      ))}
    </span>
  );
}
