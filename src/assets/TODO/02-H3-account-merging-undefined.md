# H3 · Account-merging rules for Google ↔ password are undefined

| Meter          | Value                                                      |
| -------------- | ---------------------------------------------------------- |
| Impact         | 5 — account takeover                                       |
| Likelihood     | 2                                                          |
| **Risk Score** | **10 — P2** (kept in P1 because the bug class is takeover) |
| Source         | `Brainstorming/edge-case-report-crafti-nagma.md`           |

## Problem

`users.email` is `UNIQUE` and `google_id` is `UNIQUE`, but the upsert path decides what happens when a Google identity arrives for an email that already has a `password_hash` (or vice-versa).

`email_verified` defaults to `FALSE` and is never used as a gate. Until the precedence is written down and tested, one bad branch equals "log in with Google, become someone else".

## Files of record

- auth upsert path in `app/api/auth/[...nextauth]/route.ts`
- `users` schema (`email`, `google_id`, `email_verified`)

## Fix

1. below is the rule you need to follow and update the code accordingly.
2. When someone logs in the google. their data are stored
3. When they they set password then their data is stored too password_hash
4. I do not have mailbox right now so i cannot send otp through the email and verify their email so that is wy i have the email_verified TRUE for now so do not mind the DEFAULT=TRUE
