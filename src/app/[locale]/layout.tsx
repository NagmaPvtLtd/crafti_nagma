import type { Metadata } from "next";
import { setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";

import { routing, type AppLocale } from "../../i18n/routing";

/**
 * Locale scope for the storefront. The proxy has already resolved the locale
 * (path segment → cookie → Accept-Language); this layout validates the
 * segment and hands the message bundle to every client component below it.
 *
 * `setRequestLocale` keeps pages renderable statically per locale.
 */
export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }));
}

/* A layout cannot see the pathname, so the canonical URL and its hreflang
   twins belong to each page (they are built with `buildPageMetadata()`). The
   layout only carries what is true for every page of the locale: the Open
   Graph language pair. */
export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const isHi = locale === "hi";

  return {
    openGraph: {
      locale: isHi ? "hi_IN" : "en_US",
      alternateLocale: isHi ? "en_US" : "hi_IN",
    },
  };
}

export default async function LocaleLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (!(routing.locales as readonly string[]).includes(locale)) notFound();
  setRequestLocale(locale as AppLocale);

  return <>{children}</>;
}
