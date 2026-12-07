# L6 · `stockLevel(units, lowAt = 5)` — the low-stock threshold is hard-coded

| Meter          | Value                                            |
| -------------- | ------------------------------------------------ |
| Impact         | 1                                                |
| Likelihood     | 5                                                |
| **Risk Score** | **5 — P3 LOW**                                   |
| Source         | `Brainstorming/edge-case-report-crafti-nagma.md` |

## Problem

Every product shares a low-stock threshold of 5, regardless of variant type or sales velocity, and there is no per-product override.

## Files of record

- `stockAvailability.util.ts:45`

## Fix

ek kaam karo ayesa krde ko stock urgent wala jo chip hai usme kabhi amount dikao hi na, agar 5 se niche hai ya kuch bhi ho toh hamesha generic msg show karo... It's going to be out of stock soon! ayese krke pr digit dikao hi nhi
