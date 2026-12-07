# M6 · Pricing is a stub — every product is suggested at flat ₹100

| Meter | Value |
|---|---|
| Impact | 4 |
| Likelihood | 2 |
| **Risk Score** | **8 — P3 border** |
| Source | `Brainstorming/edge-case-report-crafti-nagma.md` |

## Problem

`suggestPrice` returns `QUIZ_SUGGESTED_PRICE = 100` with a `TODO(pricing)`.

A manager who trusts the suggestion ships a real catalogue at placeholder prices.

## Files of record

- `pricing.util.ts`

## Fix

Until the real formula lands, label the suggestion in the UI as a placeholder (or hide it) so it cannot be mistaken for a calculated price.
