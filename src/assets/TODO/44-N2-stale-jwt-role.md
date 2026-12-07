# N2 · Demoted staff keep their old role until the 6-month token expires

| Meter | Value |
|---|---|
| Impact | 4 — a demoted admin keeps admin powers |
| Likelihood | 3 — any role change in normal operation |
| **Risk Score** | **12 — P2 HIGH** |
| Source | full-project sweep (not in `edge-case-report-crafti-nagma.md`) |

## Problem

`jwt` refreshes `role`, `status`, `profile_completed` from the database **only when it has an email to look up**, and that email is set only by:

```ts
if (account?.provider === "google" && profile) emailToCheck = …
if (user?.email) emailToCheck = user.email          // sign-in
if (trigger === "update" && t.email) emailToCheck = t.email
```

On every later request there is no `account`, no `user` and no `"update"` trigger, so the token is returned untouched. `getToken()` in `proxy.ts` and `getServerSession()` in `requireRole` both read that stale token.

`PATCH /api/admin/users/[userId]` changes `users.role` and writes an audit row, but **does not revoke the target's sessions** (`user_sessions` rows are deleted only on password change and at sign-in pruning). So a manager demoted to customer keeps manager API access and `/manager` / `/admin` pages for up to `SESSION_MAX_AGE_SECONDS` (6 months), and the reverse is true for a promotion.

## Files of record

- `app/api/auth/[...nextauth]/route.ts:472-540` (`jwt`)
- `app/api/admin/users/[userId]/route.ts` (`PATCH`, role update)
- `proxy.ts` (`getToken`, role weight)
- `utils/Auth/Auth.requireRole.util.ts`

## Fix

On a role change, delete the target's `user_sessions` rows (forcing a fresh sign-in) **and** shorten the token's role freshness: either re-read `role`/`status` in `jwt` on a short interval stored in the token, or bump a `role_version` column and compare it. Do the same whenever status changes (N1).
