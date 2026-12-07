# Sessions and password cooldown

Authentication uses one `user_sessions` row per signed-in device. Password login
cooldown remains part of the same auth flow.

## Schema

Migration: `src/lib/Database/Migrations/20261127200835897_user_sessions.sql`

| Column | Type | Meaning |
| --- | --- | --- |
| `user_sessions.session_id` | `CHAR(40) PRIMARY KEY` | Unique `sess_<ulid>` carried by one device's JWT |
| `user_sessions.user_id` | `CHAR(40) NOT NULL` | Account that owns the device session |
| `user_sessions.created_at` | `DATETIME NOT NULL` | Sign-in time; the absolute window counts from here |
| `user_sessions.last_seen_at` | `DATETIME NOT NULL` | Last request that used the row; the idle window counts from here |
| `users.cooldown_till` | `DATETIME NULL` | UTC moment password sign-in is allowed again |

The migration creates `user_sessions`, then drops the old shared
`users.session_id` column. `LATEST_SCHEMA.sql`, `UserRow.types.ts` and
`UserSession.types.ts` reflect the new shape.

## Lifetime policy

Two windows, both checked against the `user_sessions` row:

| Window | Length | Starts at | Ends the session when |
| --- | --- | --- | --- |
| Idle | 180 days | the last request that used the row | the device sits unused for 180 days |
| Absolute | 365 days | sign-in | the calendar passes, however busy the device |

**The idle window slides.** Any guarded request refreshes `last_seen_at` (at
most once an hour - that throttle is `SESSION_TOUCH_SECONDS`), and next-auth
re-issues the JWT cookie on every `GET /api/auth/session`, so a cookie in use
keeps moving forward as well. A customer who visits regularly is never signed
out by the clock.

**The absolute window does not slide.** It is the answer to a cookie copied off
a device: it works only until the row it names reaches its birthday, and then
the guard refuses it even if it was used a minute earlier. Nothing else would
retire a token that is used every day.

**Why this replaced the old rule.** The row used to be pruned by `created_at`
alone, and only inside a *sign-in* - so a device someone used that morning was
deleted the moment any other device of the same account signed in after six
months, and a device with an old row that never signed in again was never
pruned at all. The rule was both too eager and too lax; activity now decides,
and the guard enforces exactly what the prune removes.

The three numbers and `sessionCutoff()` live in
`src/utils/Auth/Auth.sessionPolicy.util.ts`, imported by both the sign-in prune
and the guard, so the two can never drift apart. Comparisons happen in SQL
against UTC timestamps (`last_seen_at < ?`), never by parsing a date in JS, so
a server timezone cannot move a boundary.

An expired row is deleted by the guard and answered with
`401 { "error": "Your session has expired. Please sign in again." }` — a
different sentence from the revocation answer below, so a support ticket can
say which one happened.

## Per-device sessions

1. On every Google or credentials sign-in, the NextAuth `jwt` callback creates a
   fresh `sess_<ulid>`, prunes this user's rows that are past the idle or the
   absolute window, inserts the new `user_sessions` row with `created_at` and
   `last_seen_at` both set to now, and stores the id in the token's `session_id`
   claim. The `session` callback also exposes it as `session.user.session_id`.
2. `requireRole` and its wrappers (including `requireOnlyRole`, the exact-role / no-hierarchy check) validate the token against the database, and ask the row how old it is in the same statement:

   ```sql
   SELECT session_id,
          created_at   < ? AS absolute_expired,
          last_seen_at < ? AS idle_expired,
          last_seen_at < ? AS touch_due
   FROM user_sessions
   WHERE session_id = ? AND user_id = ?
   LIMIT 1;
   ```

   A missing token claim or row returns
   `401 { "error": "Your session is no longer active. Please sign in again." }`.
   A row past either window returns `401` with the expiry sentence and is
   deleted; a row still inside both has `last_seen_at` refreshed when the last
   touch is over an hour old (see [Lifetime policy](#lifetime-policy)).
3. Normal sign-out runs `authOptions.events.signOut` and deletes only the row
   identified by the token:

   ```sql
   DELETE FROM user_sessions
   WHERE user_id = ? AND session_id = ?;
   ```

   Other devices remain signed in.
4. Changing a password in `/dashboard/profile` deletes every other device's row
   and keeps the current device's row:

   ```sql
   DELETE FROM user_sessions
   WHERE user_id = ? AND session_id <> ?;
   ```

   If a legacy token has no `session_id`, the fallback deletes all rows for that
   user. A future "sign out everywhere" action can use that same fallback
   explicitly.
5. Other profile edits do not touch `user_sessions`, so they do not sign out the
   device making the change.
6. `GET /api/auth/profile` already reads the live `users` row. Other devices see
   profile changes when they refresh that API; no profile-to-JWT synchronization
   or extra per-request profile query is added.

7. `requireRole` logs a line only when it refuses a request. The per-request
   "checking" and "allowed" lines are behind `DEBUG_AUTH=1`; production logs
   therefore carry denials and nothing else. Refusals name the account as
   `id=<user id> email=<10-char sha256>`, never the raw address, so log files
   (and whatever ships them off the box) hold no personal data.

Files: `src/app/api/auth/[...nextauth]/route.ts`,
`src/utils/Auth/Auth.requireRole.util.ts`,
`src/app/api/auth/profile/update/route.ts`, `src/types/User/JWT.types.ts`,
`src/types/User/UserSession.types.ts`.

## Password cooldown

- 5 consecutive wrong password verifications trigger a 24-hour cooldown
  (`MAX_FAILED_PASSWORD_ATTEMPTS`, `LOGIN_COOLDOWN_MS`).
- Login attempts 3 and 4 show an amber warning with the attempts used and remaining.
  Attempt 5 starts the cooldown.
- Attempts are stored in MySQL (`failed_password_attempts` and
  `last_failed_password_at`) in a sliding 24-hour window. Redis restarts, eviction,
  flushes, and outages do not reset account lockout state.
- When the threshold trips, `cooldown_till` is written. The attempt that trips it
  already sees the wait message.
- An active cooldown blocks password and Google sign-in for that account.
- Current-password verification during a profile password change uses the same
  attempt state and cooldown, returning `429` with `Retry-After` while locked.
- A correct password clears the attempt state and any stale `cooldown_till`.
- All `/api/auth/*` routes are rate-limited except the exact paths listed in
  `RATE_LIMIT_EXCLUDED_PATHS` (`/api/auth/session` and `/api/auth/csrf`). The auth
  rules keep `maxRequests` at 250. See [Rate limiting](#rate-limiting) for what
  happens while Redis is down.
- The message uses the largest remaining unit, rounded up:
  `Please try to login again after 3 hours.` → minutes → seconds.
- Cooldown errors travel as `login_cooldown|<sentence>`; attempt warnings travel as
  `login_wrong_password|<sentence>`. `LoginClient` parses both, including errors
  returned to the login page after a blocked Google redirect.

Files: `src/utils/Auth/Auth.loginCooldown.util.ts` (pure, browser-safe),
`src/utils/Auth/Auth.loginGuard.util.ts` (MySQL attempt state),
`src/app/api/auth/profile/update/route.ts`, `src/proxy.ts`,
`src/app/(components)/Pages/LoginClient.tsx`,
`src/lib/Database/Migrations/20261128101121314_password_attempt_state.sql`.

## Password policy

- One pure util, `src/utils/Auth/Auth.passwordPolicy.util.ts`, is the policy:
  8-character minimum, a local blocklist of ~180 breached passwords (no
  third-party lookup), and a refusal to reuse the account's email local part
  or name. The browser form and `POST /api/auth/profile/update` both call
  `checkNewPassword`, so the form cannot submit what the route rejects.
- `profileUpdateSchema` checks the password alone; the account-aware half runs
  in the route with the signed-in row's email and name.
- The form shows a live 4-segment meter plus a two-column checklist:
  **Must have** (the three rules the route enforces) and **For a stronger
  password** (12+ characters, mixed case, a number, a symbol, no repeated
  pattern — what carries the score to "Strong"). Satisfied lines are struck
  through and greyed out rather than removed.

## Rate limiting

`src/proxy.ts` owns the rules (an ordered list of prefixes, first match wins);
`src/lib/Redis/rateLimiter.redis.ts` owns the counter.

- The counter is one atomic Lua call: `INCR`-style on `prefix:limit:<ip>:<window
  index>`, `SET … PX` with the window, and a `prefix:blocked:<ip>` key for the
  block. Every TTL is **milliseconds** (`PX` / `PEXPIRE` / `PTTL`).
  `RateLimiter.windowTtlMs()` is the single place that decides it, because
  dividing a 60 000 ms window by 1000 expires the counter after 60 ms and
  silently disables the limit.
- **A Redis outage is a degraded mode, not an off switch.** Every rule declares
  a `fallback`:
  - `degraded` (default) — the request is counted in a per-process bucket with
    the same window, limit and block time, so 429s keep coming from a single
    instance. Buckets are pruned and capped (`LOCAL_BUCKET_MAX_ENTRIES`).
  - `closed` — answer 429 for the whole outage. Used by
    `/api/auth/callback/credentials`, `/api/auth/profile/update` and
    `/api/public/reviews/submit`: no unmetered password oracle, no spam cannon.
  - `open` — let it through; for a rule whose false block would cost more than
    the abuse it prevents.
  `failOpen` only picks `closed` when no `fallback` is set, so a rule can never
  quietly lose its limit because someone forgot one.
- `npm run test:ratelimit` pins the TTL math (milliseconds, never /1000) and the
  degraded bucket (limit still bites, another IP gets a fresh window, `closed`
  and `open` behave as declared). It bundles the module with Next's SWC loader
  (`scripts/lib/loadServerModule.mjs`) because `next/server` only resolves
  inside the bundler.

## Runtime checks

Sign-in, the 3/5 warning, fifth-attempt lockout, Google cooldown blocking,
cooldown timing, two-device sign-out, password-change revocation and the 401
revocation path are manually tested against a database. Static checks: `tsc`,
`eslint`, `next typegen`, `npm run test:ratelimit`.
