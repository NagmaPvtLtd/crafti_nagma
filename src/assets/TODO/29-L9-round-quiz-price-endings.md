# L9 · `roundQuizPrice` snaps to ₹…99 above ₹100 but to whole rupees below

| Meter | Value |
|---|---|
| Impact | 1 |
| Likelihood | 3 |
| **Risk Score** | **3 — P3 LOW** |
| Source | `Brainstorming/edge-case-report-crafti-nagma.md` |

## Problem

Prices above ₹100 end in `99`; prices below end in a whole rupee. The mixed endings look like a bug to managers and customers.

## Files of record

- `pricing.util.ts:116`

## Fix

Apply one rounding rule at every price band (or document the band split), and show the formatted price in the admin preview.
