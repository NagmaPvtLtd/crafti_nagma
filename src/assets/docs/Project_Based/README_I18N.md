# Storefront i18n — how the multilingual pages work

This document explains how the storefront speaks more than one language: the
`next-intl` setup, where the routes live, how the proxy decides a locale, and
how to add a new language or translate a new string. It describes the code as
it stands today.

Related files:

| Layer | File |
| --- | --- |
| Routing + navigation | `src/i18n/routing.ts` |
| Request locale resolution | `src/i18n/request.ts` |
| Typed messages (TS) | `src/i18n/global.d.ts` |
| Message bundles | `src/i18n/messages/en.json`, `hi.json` |
| Proxy (auth + locale) | `src/proxy.ts` |
| Root layout (html lang, fonts, provider) | `src/app/layout.tsx` |
| Locale layout (static params, metadata) | `src/app/[locale]/layout.tsx` |
| Key-parity check | `scripts/i18n-check.mjs` (`npm run i18n:check`) |

---

## 1. Languages and URL shape

| Locale | Prefix | Notes |
| --- | --- | --- |
| `en` | *(none)* | default; every URL that existed before keeps working |
| `hi` | `/hi/…` | Hindi (Devanagari) |

- `localePrefix: "as-needed"` — English is never prefixed, Hindi always is.
- Adding a language later: add its code to `routing.locales`, drop a JSON
  file in `src/i18n/messages/`, extend the `:lang(x)` CSS block if the script
  needs different typography. All Indian languages are LTR, so no RTL work.
- **Manager studio, admin pages, `/login` and every API are English-only** —
  they live outside `[locale]` and are never locale-rewritten.

## 2. Request flow

1. `src/proxy.ts` runs first: rate limiting → NextAuth session → page guards.
   Guards compare the **locale-stripped** path (`/hi/cart` checks as `/cart`),
   and denied access redirects to `/login?callbackUrl=<original URL>`, so the
   visitor returns to the language they came from.
2. Pages that live inside `[locale]` (storefront, cart, customer dashboard)
   are handed to `next-intl`'s middleware, which resolves the locale:
   path segment → `NEXT_LOCALE` cookie → `Accept-Language` → default `en` —
   and rewrites unprefixed URLs to `/en/…` internally.
3. `src/app/[locale]/layout.tsx` validates the segment (`notFound()` on
   unknown locales) and calls `setRequestLocale` so pages render statically
   per locale.
4. `src/app/layout.tsx` reads the request locale for `<html lang>` and wraps
   everything in `NextIntlClientProvider` — one provider at the root, so the
   Navbar and Footer also translate on studio pages.

## 3. Where the locale-scoped routes live

Moved under `src/app/[locale]/…`: the home page, `collections` (all three
depths plus the product page), `categories`, `search`, `about`,
`care-guide`, `how-it-is-made`, `policy/*`, `cart`, and `dashboard/*`.
Not moved: `login`, `admin`, `manager`, `api`, `not-found`,
root `opengraph-image`.

## 4. Translating strings

- Server components: `const t = await getTranslations("namespace");`
- Client components: `const t = useTranslations("namespace");`
- Locale-aware navigation: import `Link`, `usePathname`, `useRouter` from
  `src/i18n/routing` instead of `next/link` / `next/navigation` — they keep
  the current locale on every internal link. `useSearchParams` still comes
  from `next/navigation`.
- Plurals are ICU: `{count, plural, =1 {1 product} other {# products}}`.
- Typed keys: `src/i18n/global.d.ts` points `Messages` at `en.json`, so a
  wrong key fails the TypeScript build.

## 5. Typography

The root layout loads `Noto Sans Devanagari` (`--font-noto-devanagari`) as
the Devanagari fallback for Geist, and `globals.css` carries the `:lang(hi)`
overrides: larger heading leading, zero letter-spacing on tracked/uppercase
eyebrows (Devanagari has no case, and matras clip when tracking is wide).

## 6. Guards when changing things

- Run `npm run i18n:check` — it fails when `hi.json` is missing a key that
  `en.json` has (useful in CI).
- When adding a route: storefront pages go under `src/app/[locale]/…` **and**
  their path prefix must be added to `LOCALE_SCOPED_PREFIXES` in
  `src/i18n/routing.ts`, or the proxy will never rewrite it.
- When linking from anywhere in the storefront, use the `Link` from
  `src/i18n/routing`; a bare `next/link` drops the `/hi` prefix.
