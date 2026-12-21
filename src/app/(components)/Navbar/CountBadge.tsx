"use client";

/**
 * The rose count bubble shown on the right of a menu row — same look as the
 * cart counter. Hidden when there is nothing pending.
 */
export default function CountBadge({
  count,
  label,
}: {
  count?: number;
  label?: string;
}) {
  if (!count || count <= 0) return null;

  return (
    <span
      aria-label={label ?? `${count} pending`}
      className="ml-auto inline-flex min-w-4 shrink-0 items-center justify-center rounded-full bg-rose-500 px-1 text-[10px] leading-4 font-semibold tabular-nums text-white"
    >
      {count > 99 ? "99+" : count}
    </span>
  );
}
