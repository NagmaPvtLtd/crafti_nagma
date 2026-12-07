# H3 · Account-merging rules for Google ↔ password are undefined

| Meter | Value |
|---|---|
| Impact | 5 — account takeover |
| Likelihood | 2 |
| **Risk Score** | **10 — P2** (kept in P1 because the bug class is takeover) |
| Source | `Brainstorming/edge-case-report-crafti-nagma.md` |

## Problem

`users.email` is `UNIQUE` and `google_id` is `UNIQUE`, but the upsert path decides what happens when a Google identity arrives for an email that already has a `password_hash` (or vice-versa).

`email_verified` defaults to `FALSE` and is never used as a gate. Until the precedence is written down and tested, one bad branch equals "log in with Google, become someone else".

## Files of record

- auth upsert path in `app/api/auth/[...nextauth]/route.ts`
- `users` schema (`email`, `google_id`, `email_verified`)

## Fix

Define the link rule (prefer the existing row by email, require `email_verified` on the Google side), write it into `README_AUTH_SESSIONS.md`, and add a manual QA case.
