# M1 · `/dashboard` and `/admin` are still `<div>hi</div>` scaffolds

| Meter | Value |
|---|---|
| Impact | 3 |
| Likelihood | 5 |
| **Risk Score** | **15 — P1 border** |
| Source | `Brainstorming/edge-case-report-crafti-nagma.md` |

## Problem

Clicking "Dashboard" as a customer or admin renders the literal text `hi`.

Both pages are linked from the navbar via `CUSTOMER_LINKS` / `ADMIN_LINKS`.

## Files of record

- `app/[locale]/dashboard/page.tsx`
- `app/[locale]/admin/page.tsx`
- `CUSTOMER_LINKS` / `ADMIN_LINKS`

## Fix

Replace the scaffold with a real landing page, or the shared "Coming soon" card used by `/dashboard/custom-order`.
