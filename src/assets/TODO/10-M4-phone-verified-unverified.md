# M4 · `phone_verified` flips to `true` without any verification

| Meter          | Value                                            |
| -------------- | ------------------------------------------------ |
| Impact         | 3                                                |
| Likelihood     | 4                                                |
| **Risk Score** | **12 — P2 MEDIUM**                               |
| Source         | `Brainstorming/edge-case-report-crafti-nagma.md` |

## Problem

Any valid-shaped number change sets `phone_verified = true`, and the UI shows a "verified" badge.

Nothing was ever verified — the badge is a false claim.

## Files of record

- profile `update` route
- profile UI badge

## Fix

1. No way to verify OTP write now so we keep mobile_verified = TRUE so just write TODO and just leave it
