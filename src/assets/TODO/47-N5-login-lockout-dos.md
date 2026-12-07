# N5 · Five wrong passwords lock an account out of password login for 24 hours

| Meter | Value |
|---|---|
| Impact | 3 — any known customer can be locked out by a stranger |
| Likelihood | 3 — normal if the account is targeted |
| **Risk Score** | **9 — P3 border** |
| Source | full-project sweep (not in `edge-case-report-crafti-nagma.md`) |

## Problem

`MAX_FAILED_PASSWORD_ATTEMPTS = 5` and `LOGIN_COOLDOWN_MS = 24h`, counted **per account** (`users.failed_password_attempts`, `users.cooldown_till`). Nothing ties the count to the requester's IP or device.

So anyone who knows a customer's email can send five wrong passwords and lock that customer out of password login for a full day — repeatedly. Google sign-in still works, but a password-only account is simply locked. The same counter is also consumed by the "change password" flow in `profile/update`, so a failed current-password check there extends the login lockout.

## Files of record

- `utils/Auth/Auth.loginCooldown.util.ts` (constants)
- `utils/Auth/Auth.loginGuard.util.ts` (`recordFailedPasswordAttempt`)
- `app/api/auth/profile/update/route.ts` (uses the same counter)

## Fix

Keep the per-account counter but make the lockout gentler (exponential from 30s, not a flat 24h), and add an IP/device dimension so one attacker cannot lock an account alone. Consider notifying the account owner instead of blocking.
