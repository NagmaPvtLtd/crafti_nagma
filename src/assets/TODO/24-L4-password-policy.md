# L4 · Password policy is length-8 only; no breach list

| Meter | Value |
|---|---|
| Impact | 2 |
| Likelihood | 3 |
| **Risk Score** | **6 — P3 LOW** |
| Source | `Brainstorming/edge-case-report-crafti-nagma.md` |

## Problem

Any 8-character string is accepted, including `password` and `12345678`. There is no breached-password check and no comparison against the user's email/name.

## Files of record

- `profile/update` route password schema

## Fix

Require a minimum length plus a blocklist check (top-N breached passwords or a k-anonymity range lookup), and block the email local-part as the password.
