# N6 · No security headers are configured (CSP, HSTS, nosniff, frame-ancestors)

| Meter | Value |
|---|---|
| Impact | 3 — clickjacking, MIME sniffing, referrer leakage |
| Likelihood | 3 — applies to every request |
| **Risk Score** | **9 — P3 border** |
| Source | full-project sweep (not in `edge-case-report-crafti-nagma.md`) |

## Problem

`next.config.ts` sets only `devIndicators`, `trailingSlash` and `images`. There is no `headers()` block and the proxy adds none, so responses carry no:

- `Content-Security-Policy`
- `Strict-Transport-Security`
- `X-Content-Type-Options: nosniff`
- `Referrer-Policy`
- `X-Frame-Options` / `frame-ancestors`

For a store that will take payments and hosts review photos and customer avatars (remote `ik.imagekit.io` and `lh3.googleusercontent.com`), clickjacking and script-injection hardening are the baseline that is missing.

## Files of record

- `next.config.ts`

## Fix

Add a `headers()` block (or proxy-set headers) with `nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `frame-ancestors 'none'`, HSTS on https, and a CSP that allows `ik.imagekit.io`, `lh3.googleusercontent.com` and the analytics scripts this app already loads.
