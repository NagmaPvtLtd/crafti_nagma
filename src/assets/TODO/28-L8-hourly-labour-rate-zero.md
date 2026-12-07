# L8 · `hourlyLabourRate` returns 0 when productive hours ≤ 0 → a "free" product

| Meter | Value |
|---|---|
| Impact | 3 |
| Likelihood | 2 |
| **Risk Score** | **6 — P3 LOW** |
| Source | `Brainstorming/edge-case-report-crafti-nagma.md` |

## Problem

If the entered productive hours are 0 (or negative), the hourly rate divides by zero and falls back to 0, so labour contributes nothing and the suggested price is silently too low.

## Files of record

- `pricing.util.ts:73`

## Fix

Reject or clamp productive hours to a minimum before dividing, and surface a validation error rather than returning a 0 rate.
