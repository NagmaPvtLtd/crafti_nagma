import type { Metadata } from "next";
import { getLocale, getTranslations } from "next-intl/server";
import { Heart, Home, Sparkles, WifiOff } from "lucide-react";
import PageWrapper from "../../(components)/utils/PageWrapper";
import { Link, routing } from "../../../i18n/routing";
import OfflineGate from "./OfflineGate";
import RetryButton from "./RetryButton";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("offline");

  return {
    title: t("title"),
    description: t("subtitle"),
    robots: { index: false, follow: false },
  };
}

export default async function OfflinePage() {
  const t = await getTranslations("offline");
  const locale = await getLocale();

  /* The prefix-free default locale lives at "/"; every other locale is
     prefixed, so this is the same path the router would build. */
  const homeHref = locale === routing.defaultLocale ? "/" : `/${locale}`;

  return (
    <PageWrapper variant="content" position="fixed">
      <OfflineGate label={t("checking")} />

      <div className="relative flex min-h-screen items-center justify-center overflow-hidden px-4 py-12 text-stone-800 dark:text-stone-100">
        <div
          aria-hidden
          className="pointer-events-none absolute -top-24 -left-24 h-72 w-72 rounded-full bg-rose-200/40 dark:bg-rose-500/20 blur-3xl"
        />
        <div
          aria-hidden
          className="pointer-events-none absolute -right-32 bottom-0 h-80 w-80 rounded-full bg-rose-100/60 dark:bg-rose-500/15 blur-3xl"
        />

        <div className="relative z-10 w-full max-w-sm">
          <div className="mb-8 flex flex-col items-center gap-2 text-center">
            <div className="flex items-center gap-2 text-rose-300" aria-hidden>
              <Sparkles size={12} />
              <span className="h-px w-10 border-t border-dashed border-rose-200 dark:border-rose-500/30" />
              <Heart size={12} className="fill-rose-300" />
              <span className="h-px w-10 border-t border-dashed border-rose-200 dark:border-rose-500/30" />
              <Sparkles size={12} />
            </div>

            <div className="relative mt-2 flex h-16 w-16 items-center justify-center">
              <div
                aria-hidden
                className="absolute inset-1 animate-pulse rounded-full bg-rose-300/35 dark:bg-rose-500/30 blur-md"
              />
              <div className="relative flex h-12 w-12 items-center justify-center rounded-full border border-rose-200 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10">
                <WifiOff className="h-5 w-5 text-rose-500 dark:text-rose-400" />
              </div>
            </div>

            <h1 className="mt-2 text-3xl font-semibold tracking-tight text-stone-900 dark:text-stone-100 sm:text-4xl">
              {t("title")}
            </h1>
            <p className="text-sm text-stone-500 dark:text-stone-400">{t("subtitle")}</p>
          </div>

          <div className="relative overflow-hidden rounded-2xl border border-white/60 dark:border-stone-700/60 bg-white/85 dark:bg-stone-900/85 p-6 shadow-lg shadow-rose-200/20 dark:shadow-black/40 backdrop-blur-sm sm:rounded-3xl">
            <div
              aria-hidden
              className="pointer-events-none absolute -top-10 left-1/2 h-24 w-48 -translate-x-1/2 rounded-full bg-rose-200/40 dark:bg-rose-500/20 blur-3xl"
            />

            <p className="relative text-center text-xs leading-relaxed text-stone-500 dark:text-stone-400">
              {t("hint")}
            </p>

            <div className="relative mt-4 flex flex-col gap-2">
              <RetryButton
                label={t("retry")}
                busyLabel={t("connecting")}
                href={homeHref}
              />

              <Link
                href="/"
                className="flex w-full items-center justify-center gap-2 rounded-xl border border-rose-200 dark:border-rose-500/30 bg-rose-50/60 dark:bg-rose-500/10 py-2.5 text-sm font-medium text-rose-600 dark:text-rose-400 transition-colors hover:border-rose-300 dark:hover:border-rose-500/40 hover:bg-rose-100 dark:hover:bg-rose-500/15"
              >
                <Home className="h-4 w-4" />
                {t("home")}
              </Link>
            </div>
          </div>

          <div
            className="mt-8 flex items-center justify-center gap-2 text-rose-300"
            aria-hidden
          >
            <Sparkles size={12} />
            <span className="h-px flex-1 border-t border-dashed border-rose-200 dark:border-rose-500/30" />
            <Heart size={12} className="fill-rose-300" />
            <span className="h-px flex-1 border-t border-dashed border-rose-200 dark:border-rose-500/30" />
            <Sparkles size={12} />
          </div>
        </div>
      </div>
    </PageWrapper>
  );
}
