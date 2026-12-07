# M9 · i18n routing is enforced only by prose; a raw `<Link>` silently drops Hindi

| Meter | Value |
|---|---|
| Impact | 3 |
| Likelihood | 3 |
| **Risk Score** | **9 — P3 border** |
| Source | `Brainstorming/edge-case-report-crafti-nagma.md` |

## Problem

`OrdersClient.tsx:3` imports `next/link` instead of `../../../../i18n/routing`.

Key parity passes today (1742 keys, `node scripts/i18n-check.mjs` ✓) but nothing fails a build for a page dropped outside `[locale]`, and a raw `next/link` navigates without the locale prefix.

## Files of record

- `OrdersClient.tsx:3`
- `i18n/routing`
- `scripts/i18n-check.mjs`

## Fix

Replace the raw `next/link` import with the i18n routing Link, and add a lint rule (or a grep step in `i18n-check.mjs`) that fails on `next/link` imports outside the routing module.
