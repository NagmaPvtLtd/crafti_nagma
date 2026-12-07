# M3 · Phone validation has two incompatible schemas

| Meter | Value |
|---|---|
| Impact | 3 |
| Likelihood | 3 |
| **Risk Score** | **9 — P3 border** |
| Source | `Brainstorming/edge-case-report-crafti-nagma.md` |

## Problem

Two phone schemas live in one file and disagree:

- `profilePhoneSchema` requires a literal `+91` prefix.
- `indianPhoneSchema` normalizes spaces/dashes/`91` first.

A number accepted by one flow is rejected by the other.

## Files of record

- `auth.profile.zod.ts`

## Fix

Keep one canonical normalizer + schema; have profile reuse `indianPhoneSchema` and store the normalized value.
