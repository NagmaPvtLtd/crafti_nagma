# N9 · Auth redirects drop the visitor's locale

| Meter          | Value                                                          |
| -------------- | -------------------------------------------------------------- |
| Impact         | 2 — a Hindi shopper is thrown into the English UI              |
| Likelihood     | 4 — every guarded-page visit while signed out                  |
| **Risk Score** | **8 — P3 LOW**                                                 |
| Source         | full-project sweep (not in `edge-case-report-crafti-nagma.md`) |

## Problem

The page guards in `proxy.ts` redirect with hard-coded English paths:

```ts
url.pathname = "/login"; // respondUnauthorized
url.pathname = "/"; // respondForbidden
```

`callbackUrl` keeps the original path (so the return trip is fine), but the login page itself is served unprefixed, which next-intl resolves from the `NEXT_LOCALE` cookie / `Accept-Language` — not from the URL the visitor was reading. A visitor on `/hi/cart` gets bounced to an English login page (and a forbidden Hindi user lands on `/`, not `/hi`). The locale cookie may or may not save this, and the URL no longer matches what the visitor was reading.

## Files of record

- `proxy.ts` (`respondUnauthorized`, `respondForbidden`)

## Fix

Redirect to `localePrefixed(path)` — derive the active locale from the request (path segment, then cookie, then header) and build `/hi/login`, `/hi/…`, keeping the existing `callbackUrl`.
