# N1 · Nothing can ban or suspend a user — `users.status` is read everywhere and written nowhere

| Meter          | Value                                                          |
| -------------- | -------------------------------------------------------------- |
| Impact         | 3 — no way to stop an abusive account                          |
| Likelihood     | 5 — the user manager shows the control that does not exist     |
| **Risk Score** | **15 — P1 HIGH**                                               |
| Source         | full-project sweep (not in `edge-case-report-crafti-nagma.md`) |

## Problem

`users.status` (`active` / `inactive` / `banned`) is enforced in many places:

- credentials login throws `account_banned` / `account_inactive` (`auth/[...nextauth]/route.ts:201-203`)
- Google sign-in redirects with `account_banned` (`route.ts:394-396`)
- `requireRole` refuses a non-active session with 403
- the proxy treats a non-active token as logged out
- `/api/admin/users` filters by status and returns status facets
- the user manager renders a banned badge and a status filter

But **no route in the repository runs `UPDATE users SET status = …`** (grep: zero hits). `PATCH /api/admin/users/[userId]` accepts only `role`. `USER_STATUSES` is imported for _filtering_ only.

The result: the storefront has a whole trust-and-safety mechanism with no way to pull the lever.

## Files of record

- `app/api/admin/users/[userId]/route.ts` — `PATCH` accepts `role` only
- `app/api/admin/users/route.ts` — filters/facets on `status`
- `app/(components)/Pages/Admin/UserManagerClient.tsx` — status UI
- `utils/zod/admin/userManager.zod.ts` — `USER_STATUSES`

## Fix

- Add a status action (extend the PATCH body with `status`, or a dedicated `/status` route) guarded by `requireAdmin`, refusing self-suspension and suspending the last super admin. On suspend/ban, **delete the target's `user_sessions` rows** so the ban takes effect immediately (see N2 about the stale token).
- Frontend user manager ka bhi acchese bna dena. thank you
