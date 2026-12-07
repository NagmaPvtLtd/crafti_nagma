# L2 · Profile requires `address_line_2` + `landmark` while the DB allows NULL

| Meter | Value |
|---|---|
| Impact | 2 |
| Likelihood | 4 |
| **Risk Score** | **8 — P3 LOW** |
| Source | `Brainstorming/edge-case-report-crafti-nagma.md` |

## Problem

Profile validation requires `address_line_2` and `landmark`, but the DB allows NULL, so rows created elsewhere render incomplete.

`country` is uneditable while every validator is India-only.

## Files of record

- `auth.profile.zod.ts:46-50`
- address columns in the schema

## Fix

Either make `address_line_2` / `landmark` optional in the validator (matching the DB) or `NOT NULL` in the schema; make `country` explicitly fixed to `IN` and display it read-only with the same rule in every flow.
