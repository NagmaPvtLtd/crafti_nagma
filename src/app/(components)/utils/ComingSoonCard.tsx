import { MessageCircle, Sparkles } from "lucide-react";

/**
 * The dashed "Coming soon" panel used by any route that exists but has no
 * functionality yet.
 *
 * @description
 * A live route that renders nothing — or worse, placeholder text — reads as a
 * broken store. This gives the visitor a clear "not yet" instead of a dead end,
 * and keeps every stub visually identical so they look deliberate.
 *
 * Labels are passed in, so the caller owns the `next-intl` namespace.
 *
 * @param title - Headline, e.g. "Coming soon"
 * @param body - One or two sentences on what will be here
 * @param badge - Optional pill under the body
 * @param icon - Optional override for the round icon
 */
export default function ComingSoonCard({
  title,
  body,
  badge,
  icon,
}: {
  title: string;
  body: string;
  badge?: string;
  icon?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-rose-200 dark:border-rose-500/30 bg-white/70 dark:bg-stone-900/70 px-6 py-14 text-center backdrop-blur-sm sm:rounded-3xl">
      <span className="flex h-14 w-14 items-center justify-center rounded-full border border-rose-200/70 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 text-rose-500 dark:text-rose-400">
        {icon ?? <Sparkles aria-hidden className="h-6 w-6" strokeWidth={1.5} />}
      </span>
      <h2 className="mt-4 text-xl font-semibold tracking-tight text-stone-900 dark:text-stone-100 sm:text-2xl">
        {title}
      </h2>
      <p className="mt-1.5 max-w-sm text-sm leading-relaxed text-stone-600 dark:text-stone-300">
        {body}
      </p>
      {badge && (
        <span className="mt-5 inline-flex items-center gap-1.5 rounded-full border border-rose-200/70 dark:border-rose-500/30 bg-white dark:bg-stone-900 px-3 py-1.5 text-xs font-semibold text-rose-600 dark:text-rose-400">
          <MessageCircle className="h-3.5 w-3.5" />
          {badge}
        </span>
      )}
    </div>
  );
}
