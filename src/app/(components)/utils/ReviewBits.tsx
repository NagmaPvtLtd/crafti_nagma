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
    emerald: "border-emerald-200/70 bg-emerald-50 text-emerald-700",
    amber: "border-amber-200/70 bg-amber-50 text-amber-700",
    stone: "border-stone-200/70 bg-stone-50 text-stone-500",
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
              : "text-stone-300"
          }
        />
      ))}
    </span>
  );
}
