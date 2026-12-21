# Crafti Nagma — Internalisation (i18n) Handbook

> **Read this before touching any page.** Every frontend screen in this repo —
> storefront, customer dashboard, login, manager studio and admin panels — is
> locale-aware and must render in **English and Hindi**. This document is the
> contract: follow it and a new page is bilingual by default; ignore it and the
> page silently loses Hindi.

Related docs: `PROJECT_STRUCTURE.json` (folder layout),
`README_PRODUCT_STUDIO.md` (manager flows), `README_USER_MANAGER.md`.
This is the only i18n document in the repo.

---

## 1. TL;DR

- Locales: `en` (default, **no URL prefix**) and `hi` (`/hi/...`).
- Library: `next-intl` v4, routing wrapper from `next-intl/routing`.
- Every page lives under `src/app/[locale]/...`. Only `/api/*` is outside.
- Messages: `src/i18n/messages/en.json` + `hi.json`, identical key trees.
- Server component → `await getTranslations("ns")`.
- Client component → `useTranslations("ns")`.
- Links/router → import `Link` / `usePathname` / `useRouter` from the **relative**
  path to `src/i18n/routing`, never from `next/link` / `next/navigation` (except
  `useSearchParams` from `next/navigation`, which carries no locale). This project
  uses relative imports only - never `@/` (see `README_PROPER_IMPORT_INSTRUCTION.md`).
- `npm run i18n:check` before every commit.

### Languages and URL shape

| Locale | Prefix | Notes |
| --- | --- | --- |
| `en` | *(none)* | default; every URL that existed before keeps working |
| `hi` | `/hi/…` | Hindi (Devanagari) |

- `localePrefix: "as-needed"` — English is never prefixed, Hindi always is.
- Hindi is a **prefix, not a separate build**: `/hi/admin/settings` and
  `/admin/settings` render the same component with a different bundle.
- Every page is locale-scoped — storefront, customer dashboard, `/login`,
  `/manager`, `/admin`. Only `/api/*` sits outside `[locale]`.
- All Indian languages we would add are LTR, so no RTL work is involved.

---

## 2. File map

| Responsibility | File |
| --- | --- |
| Locale list, cookie, `Link`/`redirect`/`usePathname`/`useRouter`, `LOCALE_SCOPED_PREFIXES`, `stripLocalePath` | `src/i18n/routing.ts` |
| Picks the bundle for the request | `src/i18n/request.ts` |
| Adds `Messages`/`Locale` types (typos = TS error) | `src/i18n/global.d.ts` |
| Translations | `src/i18n/messages/en.json`, `hi.json` |
| Auth + rate limit + locale hand-off | `src/proxy.ts` |
| `<html lang>`, fonts, `NextIntlClientProvider` | `src/app/layout.tsx` |
| Locale validation, `generateStaticParams`, `setRequestLocale`, metadata | `src/app/[locale]/layout.tsx` |
| Key-parity guard | `scripts/i18n-check.mjs` (`npm run i18n:check`) |
| Language switcher UI | `src/app/(components)/Navbar/NavbarClient.tsx` |

---

## 3. How a request flows

```text
Browser → /hi/manager/dashboard
   │
   ├─ src/proxy.ts
   │    1. rate limit (API only)
   │    2. NextAuth session
   │    3. guards run on stripLocalePath(path)  →  "/manager/dashboard"
   │       • no session  → redirect /login?callbackUrl=<original url>
   │       • wrong role  → redirect homePageFor(user)
   │    4. isLocaleScopedPage(pagePath)?  →  handleI18nRouting(req)
   │
   ├─ next-intl middleware
   │    locale = path segment (hi) → NEXT_LOCALE cookie → Accept-Language → en
   │    /hi/manager/dashboard stays as-is; /manager/dashboard rewrites to /en/...
   │
   ├─ src/app/[locale]/layout.tsx
   │    validates segment (notFound() on garbage), setRequestLocale(locale)
   │
   └─ page/component → getTranslations / useTranslations → hi.json
```

Two rules fall out of this:

1. **Guards never see the locale prefix.** Write guards against the clean path
   (`/cart`, `/admin/settings`), never `/hi/cart`.
2. **Auth redirects keep the visitor's locale.** `proxy.ts` now redirects to
   `localePrefixed(req, path)` — derived from the request's path segment, then
   the `NEXT_LOCALE` cookie, then `Accept-Language` — so a visitor on `/hi/cart`
   is bounced to `/hi/login`, not the unprefixed English page. Do not rely on the
   middleware to re-prefix an auth bounce after the fact.

### Where the locale-scoped routes live

Every page lives under `src/app/[locale]/…`: the home page, `collections`
(category, subcategory, base product `[baseSlug]` and variant `[variantCode]`),
`categories`, `search`, `about`, `care-guide`, `how-it-is-made`, `contact`,
`policy/*`, `offline`, `cart`, `suggestions`, `dashboard/*`, `login`,
`admin/*`, `manager/*`.

Not moved: `api`, `not-found`, `manifest.ts`, `robots.ts`, `sitemap.ts`, the root
`opengraph-image`, `favicon.ico`, `globals.css` and the root layout.

`LOCALE_SCOPED_PREFIXES` in `src/i18n/routing.ts` lists every top-level
segment above; that list is what tells the proxy "this URL needs next-intl".
It holds `/collections`, `/categories`, `/search`, `/about`, `/care-guide`,
`/how-it-is-made`, `/contact`, `/policy`, `/offline`, `/cart`, `/dashboard`,
`/suggestions`, `/login`, `/manager`, `/admin`.

### robots.txt covers every locale

`src/app/robots.ts` keeps one list of **private areas** (`/admin`, `/manager`,
`/dashboard`, `/cart`, `/login`, `/offline`, `/api`) and expands it over
`routing.locales` — English prefix-free, then `/hi/…`, and `/<code>/…` for any
language added later. Never type the paths out by hand: a hard-coded English list
leaves `/hi/dashboard` and friends crawlable, and the sitemap does advertise
Hindi alternates for the public pages. A new private area therefore goes into
`PRIVATE_AREAS` in `robots.ts`; a new language needs nothing at all.

---

## 4. Adding a new page (the checklist)

### 4.1 Pick the location

| Page kind | Path |
| --- | --- |
| Public storefront | `src/app/[locale]/<segment>/page.tsx` |
| Customer area | `src/app/[locale]/dashboard/<segment>/page.tsx` |
| Admin panel | `src/app/[locale]/admin/<segment>/page.tsx` |
| Manager panel | `src/app/[locale]/manager/<segment>/page.tsx` |
| API route | `src/app/api/...` — **never** under `[locale]`, never translated |

### 4.2 Register the prefix (only for a brand-new top-level segment)

`src/i18n/routing.ts` → append to `LOCALE_SCOPED_PREFIXES`, e.g. `"/orders"`.
Without it the proxy never hands the request to next-intl and Hindi URLs 404
while English keeps working — the classic silent break. Nested pages
(`/admin/foo`) need **nothing**, `/admin` is already listed.

### 4.3 Server page skeleton

```tsx
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import MyClient from "../../../app/(components)/Pages/MyClient";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("myPage");
  return { title: t("metaTitle"), description: t("metaDescription") };
}

export default async function MyPage() {
  const t = await getTranslations("myPage");
  return (
    <main>
      <h1>{t("title")}</h1>
      <MyClient />   {/* the client part loads its own namespace */}
    </main>
  );
}
```

Do **not** use `export const metadata` with an English title on a locale-scoped
page — it freezes one language for every locale.

### 4.4 Client page skeleton

```tsx
"use client";
import { useTranslations } from "next-intl";
import { Link, useRouter } from "../../../i18n/routing";   // NOT next/link

export default function MyClient() {
  const t = useTranslations("myPage");
  const router = useRouter();
  return (
    <>
      <p>{t("intro")}</p>
      <Link href="/cart">{t("toCart")}</Link>
      <button onClick={() => router.push("/collections")}>…</button>
    </>
  );
}
```

### 4.5 Verify

```bash
npm run i18n:check        # en/hi key parity
npx tsc --noEmit          # wrong key names fail here
npx eslint .
# manual: open /<page> and /hi/<page>, switch language mid-page, click every link
```

---

## 5. Translating a string — where it goes and how it is named

### 5.1 Namespaces

| Namespace | Used by |
| --- | --- |
| `common` | shared micro-copy (loading, retry, close) plus nested `gallery` (PhotoViewer), `tags` (TagInput) and `contact` (ContactModal) |
| `menu` | navbar/hamburger labels + staff nav (`navLinks.ts` uses `labelKey`) |
| `nav` | navbar chrome (language, notifications, account, search) |
| `footer` | footer columns |
| `home` | landing page (`hero.*`, `story.*`, `process.*`, `testimonials.*`, `finalCta.*`) |
| `browse`, `collections`, `categoryList`, `category`, `product`, `card` | listing + PDP |
| `cart` | cart drawer/page |
| `search` | `/search` — query header, price filter, results and both empty states |
| `dashboard` | customer panel: `home`, `profile`, `wishlist`, `orders`, `suggestions`, `customOrder` (server pages use `getTranslations` + `generateMetadata`) |
| `about`, `howItIsMade`, `careGuide` | footer "about" trio |
| `login` | login screen |
| `admin` | `dashboard`, `suggestions`, `wishlist`, `users`, `settings`, `audit`, `payments`, `placeholders` |
| `manager` | one child per screen — see the list below |
| `errors` | error boundary copy |

The `manager` children cover the screens under `src/app/[locale]/manager`
(`dashboard`, `orders`, `cancellation-refunds`, `global-values`,
`wishlist-trend`, and `product-studio/*`):

| Child | Owned by |
| --- | --- |
| `dashboard` | `ManagerDashboardClient` (tiles, quick actions, recent activity) |
| `orders` | `ManagerOrdersClient` (order list, status flow, invoice actions) |
| `cancellationRefunds` | `CancellationRefundsClient` (paid cancellation requests, refunds) |
| `globalValues` | `GlobalValuesClient` (site-wide setting toggles) |
| `products` | `ProductListClient` (table, filters, empty state) |
| `studio` | `ProductManagerClient` (the studio landing menu) |
| `product` | `ProductDetailClient` (overview, stats, variants, reviews) |
| `variant` | `VariantDetailClient` (files, pricing, dimensions, features) |
| `addProduct` / `editProduct` | `AddProductClient` / `EditProductClient` (the 9-step forms) |
| `categories` | `GlobalCategoriesClient` |
| `options` | `GlobalOptionsClient` |
| `tags` | `GlobalTagsClient` |
| `media` | `ProductMediaManager` (upload, gallery, reorder) |
| `photos` | `ExistingPhotosModal` (linking photos across variants) |
| `quiz` | `PricingQuizModal` (price suggestion rounds) |
| `deletion` | `DeletionImpactDialog` (product/variant delete impact) |
| `common` | strings shared by several manager modals (`close`) |
| `dimensions` | `DimensionFields` (Length/Width/Height/Unit, used by add/edit product and variant) |

The wishlist trend page (`Manager/WishlistTrendClient.tsx`) reads its strings
from the `admin.wishlist` namespace, not `manager.*`.

### 5.2 Rules

- **Nested objects, not dotted keys.** `"home": { "hero": { "badge": "…" } }`,
  read as `t("hero.badge")`. A literal key named `"hero.badge"` inside `home`
  throws `INVALID_KEY`.
- Key names describe the **slot**, not the English sentence: `t("submit")` ✅,
  never `t("Save changes")`.
- Same key tree in both bundles; `npm run i18n:check` enforces it.
- Devanagari text is plain UTF-8 JSON.
- Reuse before inventing: `common.*` already has the boring words.
- **Typed keys:** `src/i18n/global.d.ts` points `Messages` at `en.json`, so a
  wrong key or a wrong namespace argument fails `tsc`, not production.

### 5.3 ICU placeholders — the #1 source of runtime crashes

```json
"minOrderNote": "Minimum order: {min} pieces."
"minOrderNote": "न्यूनतम ऑर्डर: {min} पीस।"
```

```tsx
t("minOrderNote", { min: 3 });                // ✅ formatted by next-intl
t("minOrderNote");                            // ❌ FORMATTING_ERROR
t("minOrderNote").replace("{min}", "3");      // ❌ crashes before the replace
```

Never hand-roll `.replace()` on a translated string. TypeScript will **not**
catch this — only the browser console does.

Plurals:

```json
"shopperCount": "{count, plural, one {# shopper} other {# shoppers}}"
"shopperCount": "{count, plural, one {# ग्राहक} other {# ग्राहक}}"
```

---

## 6. Data-driven components (nav bars, menus, tables)

Config arrays carry a **key**, not a label. `navLinks.ts` is the reference:

```ts
export interface NavLink {
  href: string;
  label: string;      // English fallback
  labelKey?: string;  // menu.* key — rendered when present
  icon: ElementType;
}

{ href: "/admin/audit-logs", label: "Audit Logs", labelKey: "auditLogs", icon: ScrollText }
```

```tsx
const menu = useTranslations("menu");
{link.labelKey ? menu(link.labelKey) : link.label}
```

Keep `label` in English so a missing key degrades to English instead of
showing `menu.auditLogs`. Same for `Record<Enum, string>` maps (roles,
statuses, audit actions): store keys, translate at render, fall back to the raw
server value:

```ts
ACTION_KEYS[log.action]
  ? t(ACTION_KEYS[log.action])
  : log.action.replace(/_/g, " ");
```

Shared components under `src/app/(components)/` may call `useTranslations`
too: the provider lives in the root layout, so living outside `[locale]` is not
a reason to hardcode English.

---

## 7. Formatting money, numbers and dates

- Currency: `formatCurrency()` from `src/utils/Formator/formatCurrency.util`
  (INR, `en-IN` grouping). Never build `₹${x}` by hand.
- Counts: `toLocaleString("en-IN")` — digits stay Latin in both languages.
- Dates: `formatDateTime()`; relative dates ("2 days ago") must be ICU messages.
- Never concatenate a sentence from fragments (`"Only " + n + " left"`) — word
  order differs per language. One message with a placeholder.

---

## 8. The language switcher

`NavbarClient.tsx`: desktop icon-only toggle immediately **left of the bell**;
mobile keeps the same row inside the hamburger menu. Rendered only on
locale-scoped paths.

Behaviour: set the `NEXT_LOCALE` cookie (1 year), then
`window.location.assign(target + query)` — a full reload, because pages are
server-rendered per locale. Do not convert it to `router.push()`: RSC payloads
are cached per locale and a soft navigation can keep the old messages.

---

## 9. Staff panels (login / manager / admin)

`/hi/admin/settings` and `/hi/manager/products` are valid URLs and must render
Hindi.

- In-app links inside staff components use `Link`/`useRouter`/`usePathname` from
  the relative import of `src/i18n/routing` (no `@/` alias in this repo).
- Auth redirects emit **clean** paths (`/login?callbackUrl=…`); `proxy.ts` adds the
  locale prefix itself with `localePrefixed()` - request path segment, then the
  `NEXT_LOCALE` cookie, then `Accept-Language`.
- Database values (statuses, enums, role names) arrive in English — translate
  the known set with a key map + fallback, never key on unseen values.
- The login page owns the `login` namespace, including the post-signin
  destination (`/hi` for a Hindi visitor).

---

## 10. Typography (Devanagari)

`src/app/layout.tsx` loads **Noto Sans Devanagari** as `--font-noto-devanagari`;
`globals.css` carries `:lang(hi)` overrides — extra heading line-height, and no
`letter-spacing` on tracked/uppercase eyebrows (Devanagari has no case and wide
tracking clips matras). Check `/hi` after adding any new tracked uppercase text.

The font var is `--font-noto-devanagari`; it sits after Geist in the body
`font-family`, so Latin text keeps Geist and Devanagari falls through to Noto.

---

## 11. Troubleshooting

| Symptom | Cause | Fix |
| --- | --- | --- |
| `MISSING_MESSAGE: Could not resolve 'x' in messages for locale 'hi'` | key only in `en.json` | add to `hi.json`, run `i18n:check` |
| `INVALID_KEY: Namespace keys can not contain the character '.'` | dotted key stored literally | nest it |
| `FORMATTING_ERROR: The intl string context variable "count" was not provided` | placeholder not passed | `t("key", { count })` |
| Hindi page renders English | prefix missing from `LOCALE_SCOPED_PREFIXES` | add it in `routing.ts` |
| Clicking a link drops `/hi` | `next/link` used | `Link` from the relative `i18n/routing` import |
| Active nav item never highlights on `/hi` | `usePathname` from `next/navigation` | import it from the relative `i18n/routing` path |
| All routes 500 with `Unexpected non-whitespace character after JSON at position N` | corrupt `.next` dev cache | stop dev, delete `.next`, restart |

---

## 12. Adding a third language

1. `routing.locales` in `src/i18n/routing.ts` — append the code (e.g. `"mr"`).
2. `src/i18n/messages/mr.json` — copy `en.json`, translate values, keep keys.
3. `scripts/i18n-check.mjs` compares `en` against every other bundle.
4. `globals.css` — add a `:lang(mr)` block only if the script needs it.
5. Add the new locale's label to the `nav` namespace; the switcher is driven by
   `routing.locales`.

---

## 13. Code review checklist for any PR touching UI

- [ ] New strings exist in **both** bundles, same key path.
- [ ] No literal English left in JSX text, `placeholder`, `title`, `aria-label`,
      `toast.*`, `alert()`, `confirm()`, `<option>` labels.
- [ ] No `next/link` / `next/navigation` router inside `[locale]`.
- [ ] Every ICU placeholder is passed to `t()`.
- [ ] `npm run i18n:check`, `npx tsc --noEmit`, `npx eslint .` clean.
- [ ] Visited `/page` and `/hi/page`, switched language twice, reloaded, and
      clicked through one navigation chain.
