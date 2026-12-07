# M3 · Phone validation has two incompatible schemas

| Meter          | Value                                            |
| -------------- | ------------------------------------------------ |
| Impact         | 3                                                |
| Likelihood     | 3                                                |
| **Risk Score** | **9 — P3 border**                                |
| Source         | `Brainstorming/edge-case-report-crafti-nagma.md` |

## Problem

Two phone schemas live in one file and disagree:

- `profilePhoneSchema` requires a literal `+91` prefix.
- `indianPhoneSchema` normalizes spaces/dashes/`91` first.

A number accepted by one flow is rejected by the other.

## Files of record

- `auth.profile.zod.ts`

## Fix

1. The number has to stored in such was, "+91" + the number so update whatever validation you want to udpate but make it so the number with +91 is stored in db and same is shown in the public where number is being rendered
2. in the edit profile when asking for the number, automatically pre-add the +91 so the user would find it easy to just simply enter their number
