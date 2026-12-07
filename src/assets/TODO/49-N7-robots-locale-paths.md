# N7 · robots.txt does not block the Hindi copies of private pages

| Meter          | Value                                                          |
| -------------- | -------------------------------------------------------------- |
| Impact         | 2 — private pages crawlable/indexable                          |
| Likelihood     | 4 — every `/hi/...` page is linked in the UI                   |
| **Risk Score** | **8 — P3 LOW**                                                 |
| Source         | full-project sweep (not in `edge-case-report-crafti-nagma.md`) |

## Problem

`robots.ts` disallows the unprefixed paths only:

```
/admin  /manager  /dashboard  /cart  /login  /offline  /api/
```

The site also serves the same pages under `/hi/` and the sitemap emits `hi` alternates for public pages. So `/hi/admin`, `/hi/dashboard`, `/hi/cart`, `/hi/login`, `/hi/manager` and `/hi/offline` are **not** disallowed. A crawler that follows a Hindi nav link (or a shared URL) is allowed to fetch a page that redirects to login — wasted crawl budget and, if any of them ever renders before the guard, indexable private HTML.

## Files of record

- `app/robots.ts`
- `src/i18n/routing.ts` (`LOCALE_SCOPED_PREFIXES`)

## Fix

Generate the disallow list from the locale list (`["", "/hi"]` × the private prefixes) instead of hard-coding English paths, so adding a locale automatically covers it.
