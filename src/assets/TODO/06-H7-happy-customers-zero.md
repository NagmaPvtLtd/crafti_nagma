# H7 · The storefront's most-visible number is hard-wired to `0`

| Meter          | Value                                            |
| -------------- | ------------------------------------------------ |
| Impact         | 4 — a "0 happy customers" store looks abandoned  |
| Likelihood     | 5 — it _is_ 0 today                              |
| **Risk Score** | **20 — P1 HIGH**                                 |
| Source         | `Brainstorming/edge-case-report-crafti-nagma.md` |

## Problem

`total-orders-completed/route.ts:27` returns `0` with `TODO(orders)`. `useHappyCustomers.ts:51` renders it.

There is nothing to show and no fallback label.

## Files of record

- `app/api/public/**/total-orders-completed/route.ts:27`
- `useHappyCustomers.ts:51`

## Fix

120 is the real amount which is currently shown, when the order api will be made properly then it'll simply start adding the sum ( 120 + Nth number of orders ) so dont do anything
