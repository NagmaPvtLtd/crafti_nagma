# L7 · `quizPrice` clamps negatives but not the *margin* upper bound

| Meter | Value |
|---|---|
| Impact | 3 |
| Likelihood | 2 |
| **Risk Score** | **6 — P3 LOW** |
| Source | `Brainstorming/edge-case-report-crafti-nagma.md` |

## Problem

A negative price is clamped, but an absurd margin (e.g. a mis-typed labour hour) can produce an enormous suggested price with no cap or warning.

## Files of record

- `pricing.util.ts:105`

## Fix

Clamp the computed margin/price to a sane range and flag out-of-range inputs in the admin UI instead of silently returning the result.
