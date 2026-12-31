# Sessions and password cooldown

Authentication uses one `user_sessions` row per signed-in device. Password login
cooldown is part of the same auth flow.

## Schema

Migration: `src/lib/Database/Migrations/20261127200835897_user_sessions.sql`

| Column                       | Type                   | Meaning                                                          |
| ---------------------------- | ---------------------- | ---------------------------------------------------------------- |
| `user_sessions.session_id`   | `CHAR(40) PRIMARY KEY` | Unique `sess_<ulid>` carried by one device's JWT                 |
| `user_sessions.user_id`      | `CHAR(40) NOT NULL`    | Account that owns the device session                             |
| `user_sessions.created_at`   | `DATETIME NOT NULL`    | Sign-in time; the absolute window counts from here               |
| `user_sessions.last_seen_at` | `DATETIME NOT NULL`    | Last request that used the row; the idle window counts from here |
| `users.cooldown_till`        | `DATETIME NULL`        | UTC moment password sign-in is allowed again                     |

The migration creates `user_sessions`, then drops the old shared
`users.session_id` column. `LATEST_SCHEMA.sql`, `UserRow.types.ts` and
`JWT.types.ts` (`session_id`) reflect the new shape.

## Lifetime policy

Two windows, both checked against the `user_sessions` row:

| Window   | Length   | Starts at                          | Ends the session when                        |
| -------- | -------- | ---------------------------------- | -------------------------------------------- |
| Idle     | 180 days | the last request that used the row | the device sits unused for 180 days          |
| Absolute | 365 days | sign-in                            | the calendar passes, however busy the device |

**The idle window slides.** Any guarded request refreshes `last_seen_at` (at
most once an hour - that throttle is `SESSION_TOUCH_SECONDS`), and next-auth
re-issues the JWT cookie on every `GET /api/auth/session`, so a cookie in use
keeps moving forward as well. A customer who visits regularly is never signed
out by the clock.

**The absolute window does not slide.** It is the answer to a cookie copied off
a device: it works only until the row it names reaches its birthday, and then
the guard refuses it even if it was used a minute earlier. Nothing else would
retire a token that is used every day.

**Why activity decides, not the sign-in.** Pruning on `created_at` alone, and only
inside a _sign-in_, would delete a device someone used that morning the moment any
other device of the same account signed in after six months - and would never prune a
device whose old row never signed in again. Activity decides, and the guard enforces
exactly what the prune removes.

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
`src/app/api/auth/profile/update-profile/route.ts`, `src/types/User/JWT.types.ts`.

## Google One Tap

Signed-out visitors can sign in with Google's top-right One Tap prompt. The
Google Identity Services (GIS) script is loaded once in the root layout
(`src/app/layout.tsx`) with `next/script` (`id="google-one-tap-script"`,
`strategy="afterInteractive"`). The root layout calls
`getServerSession(authOptions)` and mounts `GoogleOneTap` only when there is no
session and `GOOGLE_CLIENT_ID` is set.

### Flow

1. `src/app/(components)/Auth/GoogleOneTap.tsx` waits for
   `window.google.accounts.id` (it checks immediately, listens for the script's
   `load` event, and uses `window.onGoogleLibraryLoad`), then calls
   `initialize()` with the server-provided `GOOGLE_CLIENT_ID`, `context: "signup"`,
   `auto_select: false`, `cancel_on_tap_outside: true`, `itp_support: true`, and
   calls `prompt()`.
2. The credential callback signs in through NextAuth with
   `signIn("google-one-tap", { credential, redirect: false, callbackUrl })`.
   On `/login`, `/en/login` or `/hi/login` it keeps a safe in-app `callbackUrl`;
   elsewhere it returns to the current page.
3. The `google-one-tap` Credentials provider in
   `src/app/api/auth/[...nextauth]/route.ts` verifies the ID token with
   `google-auth-library`'s `OAuth2Client.verifyIdToken` (audience
   `GOOGLE_CLIENT_ID`, issuer/expiry checked by the library, `email_verified`
   required), parses only `sub`, `email`, `name` and `picture` through
   `googleProfileSchema`, then calls `signInWithGoogleProfile()`.
4. `src/utils/Auth/Auth.googleIdentity.util.ts` owns the shared gate chain and
   account upsert for both Google OAuth and One Tap: `backend:login` lock,
   profile parse, **`@gmail.com`-only email check**
   (`google_email_not_gmail`), `backend:signup` lock, India geo check on new
   accounts, banned/inactive checks, `google_id` conflict refusal,
   concurrent-signup retry, password attempt clearing, linking/updating the
   existing row, and creating a new customer row. The Gmail check runs before
   any account lookup or row creation, so both new sign-ups and existing
   non-Gmail Google accounts are refused. Neither Google provider may duplicate
   these gates.
5. The `signIn` callback accepts `google-one-tap` because the gates already ran
   in `authorize()`. The normal `jwt` callback then creates the `user_sessions`
   row and session claims exactly like any other sign-in. Gate failures thrown
   from `authorize()` become NextAuth errors; the client maps them with
   `resolveAuthError`.
6. On success the client resets the wishlist store (`wishlist:reset`) and
   navigates to the resolved callback URL. On sign-out
   `NavbarClient.handleSignOut()` calls `google.accounts.id.disableAutoSelect()`
   so a stale Google account is not auto-selected.

### Dependencies and configuration

- `google-auth-library` is a direct dependency and is the only ID-token
  verifier. Do not add `jose` for this flow.
- `GOOGLE_CLIENT_ID` is read on the server and passed to the client component as
  a prop. There is no `NEXT_PUBLIC_GOOGLE_CLIENT_ID` requirement.
- GIS is current FedCM-based One Tap; `use_fedcm_for_prompt` is deprecated and
  ignored by Google, so do not add it. `use_fedcm_for_button` applies only to
  the JavaScript-rendered button flow.
- The Google Cloud OAuth Web Client needs the site origins under **Authorized
  JavaScript origins** (`http://localhost:3000` and the production origin; add
  both `http://localhost` and `http://localhost:<port>` for local testing).
- CSP must allow GIS (see `README_API_STRUCTURE.md` and `next.config.ts`):
  `https://accounts.google.com/gsi/client` in `script-src`,
  `https://accounts.google.com/gsi/` in `connect-src` and `frame-src`, and
  `https://accounts.google.com/gsi/style` in `style-src`. Without these the
  browser blocks `/gsi/client`, `window.google` stays undefined, and One Tap
  never initializes.
- `/api/auth/callback/google-one-tap` currently uses the generic `/api/auth`
  rate-limit rule in `src/proxy.ts`. If it ever needs the stricter `closed`
  fallback used by `/api/auth/callback/credentials`, add a dedicated rule above
  the generic one.
- On sign-out `disableAutoSelect()` only disables automatic selection; it does
  not revoke the Google session.

### Why One Tap may not appear (check in this order)

1. **CSP:** browser console shows a `Content-Security-Policy` violation for
   `accounts.google.com/gsi/client`; fix the allowlist and restart/redeploy
   after editing `next.config.ts`.
2. **No Google session:** One Tap is not shown when the browser has no active
   Google session (Google returns an empty FedCM account list), or when the user
   disabled third-party sign-in / Google Account sign-in prompts for the site.
   The login page's normal Google button remains the working fallback.
3. **Wrong origin:** `http://localhost:3000` or the production origin is missing
   from the OAuth client's authorized JavaScript origins.
4. **Cooldown:** manually closing One Tap can suppress it for a period defined
   by Google/browser; reset site permissions in Chrome to test again.
5. **Deployment:** HTTPS is required in production (localhost is accepted for
   development), and a running server must restart after `next.config.ts`
   changes.

Files: `src/app/(components)/Auth/GoogleOneTap.tsx`, `src/app/layout.tsx`,
`src/app/api/auth/[...nextauth]/route.ts`,
`src/utils/Auth/Auth.googleIdentity.util.ts`, `src/app/(components)/Navbar/NavbarClient.tsx`,
`next.config.ts`, `src/i18n/messages/en.json`, `src/i18n/messages/hi.json`.

## Token freshness (`users.role_version`)

The token carries `role`, `status` and `profile_completed`, and those claims go stale
the moment an admin changes the account. Every token therefore also carries
`users.role_version`:

- `PATCH /api/admin/users/[userId]` writes `role_version = role_version + 1` in the
  same statement that changes `role` or `status`, and deletes that account's
  `user_sessions` rows. A counter bump, never a timestamp comparison, so clock skew
  and two changes in the same second cannot look identical.
- The NextAuth `jwt` callback re-reads `role_version` for the token's user and keeps
  the token's role/status claims only while the two match. A mismatch rebuilds them
  from the live row, so a demoted manager holds `customer` powers on the next request.
- The column is `INT UNSIGNED NOT NULL DEFAULT 0`, sitting directly after `status`
  (`20261208114742142_role_version.sql`), mirrored in `LATEST_SCHEMA.sql` and typed on
  `UserRow` / `JWT`.
- A missing user row leaves the token untouched; a deleted account is refused earlier,
  because `requireRole` finds no `user_sessions` row for it.

Files: `src/app/api/auth/[...nextauth]/route.ts`,
`src/app/api/admin/users/[userId]/route.ts`, `src/types/User/JWT.types.ts`.

## Password cooldown

Two counters, two owners (ticket N5): the **IP** holds the low lock, the
**account** holds only a high backstop. A stranger must never be able to lock a
customer out of password login.

- 5 wrong passwords from one IP bucket cool **that IP** for 24 hours
  (`MAX_FAILED_PASSWORD_ATTEMPTS`, `LOGIN_COOLDOWN_MS`). The account is untouched.
  The bucket is stored in Redis (`login_fail:<env>:<ip>`, `RedisKeyService.loginFailure`)
  with `INCR` + a single `EXPIRE` on the first hit, so the window ends on its own
  and a parallel burst cannot slip past the threshold. A Redis outage fails open —
  losing Redis must not become a site-wide login outage.
- IPv6 is aggregated to its `/64` prefix and IPv4-mapped IPv6 is reduced to the
  IPv4 it carries (`Auth.clientIp.util`), otherwise one `/64` would hand an
  attacker billions of free buckets.
- 20 account-wide failures (`MAX_ACCOUNT_FAILED_ATTEMPTS`) trip the backstop and
  write `cooldown_till`. Attempts are kept in MySQL (`failed_password_attempts`,
  `last_failed_password_at`) in a sliding 24-hour window, so Redis flushes cannot
  erase the backstop.
- Login attempts 3 and 4 show an amber warning with the attempts used and remaining.
  Attempt 5 cools the IP.
- **A correct password always wins.** The cooldown is never checked before
  `bcrypt.compare`; it only stops further guesses. A real customer signs in from a
  cooled address, from a new one, and through Google.
- Google sign-in never consults the cooldown (deliberate: it proves identity), and a
  successful Google sign-in clears the password attempt state.
- Current-password verification during a profile password change uses the same
  counters, so a stranger's failed logins cannot freeze the owner's password change;
  a locked IP or account gets `429` with `Retry-After`.
- A wrong password from a locked IP or account makes `authorize` throw
  `login_recovery_required`. `LoginClient` routes that to `/[locale]/login/recover`,
  which re-submits the same credentials flow: the correct password signs in and lands
  on `/dashboard/profile?changePassword=1` with the change-password prompt open; a
  wrong one cools the IP and shows one generic sentence, revealing no thresholds.
- The header is trusted only because Vercel overwrites `x-forwarded-for`; the order
  (`x-vercel-forwarded-for` → `x-forwarded-for` → `cf-connecting-ip` → `x-real-ip`) is
  documented beside `getClientIp`. Putting a CDN in front without revisiting it turns
  the per-IP lock into one site-wide lock.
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
`src/app/api/auth/profile/update-profile/route.ts`, `src/proxy.ts`,
`src/app/(components)/Pages/LoginClient.tsx`,
`src/lib/Database/Migrations/20261128101121314_password_attempt_state.sql`.

## Password policy

- One pure util, `src/utils/Auth/Auth.passwordPolicy.util.ts`, is the policy:
  8-character minimum, a local blocklist of ~180 breached passwords (no
  third-party lookup), and a refusal to reuse the account's email local part
  or name. The browser form and `POST /api/auth/profile/update-profile` both call
  `checkNewPassword`, so the form cannot submit what the route rejects.
- `profileUpdateSchema` checks the password alone; the account-aware half runs
  in the route with the signed-in row's email and name.
- The form shows a live 4-segment meter plus a two-column checklist:
  **Must have** (the three rules the route enforces) and **For a stronger
  password** (12+ characters, mixed case, a number, a symbol, no repeated
  pattern — what carries the score to "Strong"). Satisfied lines are struck
  through and greyed out rather than removed.

## Rate limiting

`src/proxy.ts` owns the rules (an ordered list of rules, each with one or more
prefixes; the first matching rule wins, so prefixes with the same limits share
one rule);
`src/lib/Redis/rateLimiter.redis.ts` owns the counter. Custom rules are for
public and common-user APIs only. The staff groups `/api/manager/*`,
`/api/admin/*` and `/api/admin-super/*` have no custom rule, so staff requests
use the default base limit (250 requests per 60 seconds).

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
    `/api/auth/callback/credentials`, `/api/auth/profile/update-profile` and
    `/api/user/review-submit`: no unmetered password oracle, no spam cannon.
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
