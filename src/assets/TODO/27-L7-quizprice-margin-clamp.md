# L7 · `quizPrice` clamps negatives but not the _margin_ upper bound

| Meter          | Value                                            |
| -------------- | ------------------------------------------------ |
| Impact         | 3                                                |
| Likelihood     | 2                                                |
| **Risk Score** | **6 — P3 LOW**                                   |
| Source         | `Brainstorming/edge-case-report-crafti-nagma.md` |

## Problem

A negative price is clamped, but an absurd margin (e.g. a mis-typed labour hour) can produce an enormous suggested price with no cap or warning.

## Files of record

- `pricing.util.ts:105`

## Fix

1. Clamp the computed margin/price to a sane range and flag out-of-range inputs in the admin UI instead of silently returning the result.

## Admin review

- For fun we can show the minus thing as well etc etc to actually show the admin that they are pricing too low and in such cases going on loss. but When it comes to final selection, as it is / floor / ciel then it'll not allow the minus as the price. it'll give error and ask admin to update the fields to select appropriate price which gives profit. you cant have loss !
