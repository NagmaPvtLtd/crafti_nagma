import { defineRouting } from "next-intl/routing";
import { createNavigation } from "next-intl/navigation";

/* -------------------------------------------------------------------------- */
/*  i18n routing — the single source of locale truth for the storefront        */
/* -------------------------------------------------------------------------- */

/**
 * Pan-India storefront: English is the default (and stays prefix-free, so
 * every URL that exists today keeps working), Hindi lives under `/hi/…`.
 * Adding a language later means adding its code here plus a messages file.
 *
 * Every page is scoped — storefront, dashboard and the staff panels alike —
 * so any frontend screen can be shown in either language. Only `/api/*`
 * stays outside the locale tree.
 */
export const routing = defineRouting({
  locales: ["en", "hi"],
  defaultLocale: "en",
  localePrefix: "as-needed",
  /* The language switcher and the middleware both rely on this cookie. */
  localeCookie: {
    name: "NEXT_LOCALE",
    maxAge: 60 * 60 * 24 * 365,
  },
});

/** Locale-aware `Link`, `redirect`, `usePathname` and `useRouter`. */
export const { Link, redirect, usePathname, useRouter, getPathname } =
  createNavigation(routing);

/** Narrow type for the locale picked by middleware / params. */
export type AppLocale = (typeof routing.locales)[number];

/** Type guard for values that arrive from URLs, cookies or headers. */
export function isAppLocale(value: string): value is AppLocale {
  return (routing.locales as readonly string[]).includes(value);
}

/**
 * The page prefixes that live inside `[locale]`. The proxy uses this list to
 * decide whether a request should be handed to next-intl's middleware —
 * everything else (APIs, unknown paths) must NOT be rewritten.
 *
 * Every page of the product lives here now: the storefront, the customer
 * dashboard, and the staff panels (/login, /manager, /admin) — so the whole
 * frontend can render in English or Hindi.
 */
export const LOCALE_SCOPED_PREFIXES = [
  "/collections",
  "/categories",
  "/search",
  "/about",
  "/care-guide",
  "/how-it-is-made",
  "/contact",
  "/policy",
  "/offline",
  "/cart",
  "/dashboard",
  "/suggestions",
  "/login",
  "/manager",
  "/admin",
] as const;

/** Strips a leading `/en` or `/hi` segment; `/hi/cart` → `/cart`. */
export function stripLocalePath(pathname: string): string {
  for (const locale of routing.locales) {
    const prefix = `/${locale}`;
    if (pathname === prefix) return "/";
    if (pathname.startsWith(`${prefix}/`)) {
      return pathname.slice(prefix.length) || "/";
    }
  }
  return pathname;
}

/** Inverse of `stripLocalePath` — is this URL carrying a locale segment? */
export function hasLocalePath(pathname: string): boolean {
  return pathname !== stripLocalePath(pathname);
}
