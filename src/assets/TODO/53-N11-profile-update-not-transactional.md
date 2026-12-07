# N11 · Profile update is not transactional: a password change can persist after the request fails

| Meter          | Value                                                          |
| -------------- | -------------------------------------------------------------- |
| Impact         | 3 — user is told it failed while the password changed          |
| Likelihood     | 2 — needs a mid-request failure                                |
| **Risk Score** | **6 — P3 LOW**                                                 |
| Source         | full-project sweep (not in `edge-case-report-crafti-nagma.md`) |

## Problem

`POST /api/auth/profile/update` writes three separate things on one connection with **no `beginTransaction`**:

1. `UPDATE users SET … password_hash = ? …`
2. `DELETE FROM user_sessions WHERE user_id = ? AND session_id <> ?`
3. `auditLog.log` (swallowed on failure)

If step 2 fails, the handler returns 500 "server_error" — but the profile and the new password are already committed. The shopper retries with the old password (which no longer works), or with the new one, and the other devices were never signed out. The reverse ordering problem exists too: the hash is computed and compared before the update, so a partial failure is invisible.

## Files of record

- `app/api/auth/profile/update/route.ts`

## Fix

Wrap the profile update and the session revoke in one transaction (the audit row may stay outside, best-effort), roll back on failure, and return an error only when nothing was written.
