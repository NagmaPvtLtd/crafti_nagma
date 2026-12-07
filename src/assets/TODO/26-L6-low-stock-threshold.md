# L6 · `stockLevel(units, lowAt = 5)` — the low-stock threshold is hard-coded

| Meter | Value |
|---|---|
| Impact | 1 |
| Likelihood | 5 |
| **Risk Score** | **5 — P3 LOW** |
| Source | `Brainstorming/edge-case-report-crafti-nagma.md` |

## Problem

Every product shares a low-stock threshold of 5, regardless of variant type or sales velocity, and there is no per-product override.

## Files of record

- `stockAvailability.util.ts:45`

## Fix

Allow a per-product (or per-category) `low_stock_at` column and pass it in, keeping 5 as the default.
