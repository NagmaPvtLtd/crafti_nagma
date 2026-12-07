# M6 · Pricing is a stub — every product is suggested at flat ₹100

| Meter          | Value                                            |
| -------------- | ------------------------------------------------ |
| Impact         | 4                                                |
| Likelihood     | 2                                                |
| **Risk Score** | **8 — P3 border**                                |
| Source         | `Brainstorming/edge-case-report-crafti-nagma.md` |

## Problem

`suggestPrice` returns `QUIZ_SUGGESTED_PRICE = 100` with a `TODO(pricing)`.

A manager who trusts the suggestion ships a real catalogue at placeholder prices.

## Files of record

- `pricing.util.ts`

## Fix

Until the real formula lands, label the suggestion in the UI as a placeholder (or hide it) so it cannot be mistaken for a calculated price.

# EXTRA

- Bruh the suggest price modal properly asks for the questions to figure out hourly rate then it shows hourly rate then hourly rate went to the next stage and then it helps figure out the final price. i do not know what you are talking about. it already exists so please find it and figure out and then delete this pricing.util.ts if it is outdated file.
