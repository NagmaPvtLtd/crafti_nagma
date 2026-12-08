# N5 · Five wrong passwords lock an account out of password login for 24 hours

| Meter          | Value                                                          |
| -------------- | -------------------------------------------------------------- |
| Impact         | 3 — any known customer can be locked out by a stranger         |
| Likelihood     | 3 — normal if the account is targeted                          |
| **Risk Score** | **9 — P3 border**                                              |
| Source         | full-project sweep (not in `edge-case-report-crafti-nagma.md`) |

## Problem

`MAX_FAILED_PASSWORD_ATTEMPTS = 5` and `LOGIN_COOLDOWN_MS = 24h`, counted **per account** (`users.failed_password_attempts`, `users.cooldown_till`). Nothing ties the count to the requester's IP or device.

So anyone who knows a customer's email can send five wrong passwords and lock that customer out of password login for a full day — repeatedly. Google sign-in still works, but a password-only account is simply locked. The same counter is also consumed by the "change password" flow in `profile/update`, so a failed current-password check there extends the login lockout.

## Files of record

- `utils/Auth/Auth.loginCooldown.util.ts` (constants)
- `utils/Auth/Auth.loginGuard.util.ts` (`recordFailedPasswordAttempt`)
- `app/api/auth/profile/update/route.ts` (uses the same counter)

## Status

Decided — **IP-scoped lockout with a recovery step**. Do not widen the account-level lock; the account counter becomes a deliberately high backstop only.

---

# The decision

There is no notification channel, so the owner cannot be told out-of-band that someone is attacking them. That removes "notify the owner" from the table and forces the question to be: **who holds the lock, and who may lift it?**

Answer: the **IP** holds the lock, and the **correct password** lifts it. The account itself is never locked at the low threshold.

## Attack → outcome table

| Actor     | What they do                          | Result                                                                   |
| --------- | ------------------------------------- | ------------------------------------------------------------------------ |
| Attacker  | 5 wrong passwords on IP-A             | IP-A cooled 24h. **Account untouched.**                                  |
| Attacker  | rotates to IP-B, IP-C…                | sees the recovery page; every further wrong guess cools **that** IP only |
| Attacker  | switches to Google OAuth              | cannot — they hold no Google session for that account                    |
| Real user | correct password from a **new** IP    | **signs in**, sees the attack notice, prompted to change password        |
| Real user | correct password from a **cooled** IP | **signs in** anyway — the lock never gates a correct password            |
| Real user | wrong password from a new IP          | that IP is cooled 24h, recovery page blocks further guesses              |
| Real user | enters via Google                     | signs in normally, bypasses the password cooldown entirely               |

Net effect: an attacker with a proxy pool gets **at most one guess per IP**, and every guess costs them an IP. The real user always has a path in and is told what happened.

---

# Steps

Sequential. Run `npx tsc --noEmit -p tsconfig.json` and `npx eslint` on every touched path at the end.

## 1. Raise the account threshold so a stranger cannot reach it

`Auth.loginCooldown.util.ts`:

```ts
/** Wrong passwords from one IP before that IP cools down. */
export const MAX_FAILED_PASSWORD_ATTEMPTS = 5;

/** Account-wide backstop — only a distributed attacker who already rotates IPs gets here. */
export const MAX_ACCOUNT_FAILED_ATTEMPTS = 20;

/** Cooldown length after too many wrong passwords. */
export const LOGIN_COOLDOWN_MS = 24 * 60 * 60 * 1000;
```

`5` moves from "locks the account" to "cools the IP". The account counter keeps its own, deliberately high, threshold so a distributed attack still terminates somewhere.

## 2. Make a correct password always win

`app/api/auth/[...nextauth]/route.ts`, inside `authorize`. **Today the cooldown is checked at line 217, before `bcrypt.compare` at 221** — that order is what makes the lock absolute, and it would make the recovery page impossible. Restructure:

```ts
/* ---- cooldown gates further guesses, never the correct one ---- */
const ip = getClientIp(await headers());
const cooling = cooldownError(dbUser.cooldown_till);
const ipCooling = await ipCooldownTill(ip);

const valid = await bcrypt.compare(password, dbUser.password_hash);

if (!valid) {
  /* Wrong guess: cool this IP and count the account failure. */
  await recordFailedPasswordAttempt(conn, dbUser.id); // account backstop
  await recordIpFailure(ip); // per-IP counter

  if (ipCooling || cooling) {
    throw new Error(
      `${LOGIN_COOLDOWN_PREFIX}${loginCooldownMessage(ipCooling ?? coolingTill)}`,
    );
  }
  return redirectToRecovery(); // see step 5
}

/* Correct password, even from a cooled IP. */
await clearPasswordAttempts(conn, dbUser.id);
await clearIpFailures(ip);
return userDto;
```

**Ordering rule:** never `if (cooling) return` before the compare. If the compare is skipped, a real user behind a shared NAT is locked out by a stranger's five guesses — the exact bug this ticket exists to fix.

Cost: one bcrypt run (~250 ms) per cooled-IP attempt. That is the deliberate trade — it caps an attacker to one guess per IP per cycle while keeping the owner's escape route open.

## 3. Per-IP counter in Redis

`RedisKeyService` — follow the `geoIntel` pattern:

```ts
static loginFailure(ip: string): { redis_key: string; redis_ttl: number } {
  const env = getProduction();
  const dbName = getDBName();
  return {
    redis_key: `${dbName}:login_fail:${env}:${ip}`,
    redis_ttl: ONE_DAY,
  };
}
```

`Auth.loginGuard.util.ts` gains `recordIpFailure`, `ipCooldownTill`, `clearIpFailures` built on `INCR` (atomic — a parallel burst must not blow past 5) and `EXPIRE` set once on the first `INCR`, not on every hit.

**IPv6 must be aggregated to `/64`** before it is used as a key, otherwise a single `/64` hands an attacker billions of free buckets. Normalise in one helper and call it once, at the edge of the IP helper — never inline.

## 4. Decide IP trust — do not inherit `getClientIp` blindly

`Auth.isFromIndia.util.ts` trusts the **first** public entry of `x-forwarded-for`. That is correct only if the proxy _overwrites_ the header. If it _appends_ (`$proxy_add_x_forwarded_for`), the client controls the first entry and the per-IP lock becomes a free bypass.

Verify the nginx/Vercel behaviour once and pin the answer in a comment beside the helper. If the header cannot be trusted the whole IP dimension is decorative — this step is a blocker, not a nicety.

## 5. The recovery step

New route **`app/[locale]/login/recover/page.tsx`** (confirmed: no recover page exists today).

**When it is shown:** the user submits email + password, the password is **wrong**, and `ipCooling || cooling` is active for this IP or account. `authorize` cannot carry a redirect in its return value, so it throws a typed marker:

```ts
export const RECOVERY_REQUIRED = "login_recovery_required";
```

`LoginClient.handleCredentials` matches that marker — same pattern as `parseCooldownError` / `parseWrongPasswordError` already in that file — and `router.push("/login/recover")` instead of an error toast.

**What the page says**, translated (the frontend is locale-aware; a hardcoded English string breaks `/hi`):

> Someone tried to sign in to your account several times. Enter your password to confirm it is you, then change it.

**What the page does** — re-submits through the same credentials flow:

- Password **correct** → session issued → redirect to `/dashboard/profile` with the "change your password now" prompt.
- Password **wrong** → this IP cools for 24h → generic message: _"Sorry, we could not confirm it is you."_ No thresholds or counters revealed.

**Do not** ask for the new password inside the recovery form. Redirect to the profile page with a banner — the change-password flow already lives there (`ProfileClient.tsx:498`), and duplicating it duplicates its validation.

## 6. Google sign-in bypasses everything — keep it that way

`signIn` short-circuits credentials at line 306 and never consults `cooldown_till`. That is the intended escape hatch: a real user with a Google account always gets in, even with every IP cooled. Keep it, and say in the code that it is deliberate.

Pre-existing wart inherited here: a successful Google sign-in does **not** call `clearPasswordAttempts`, so a stale `cooldown_till` survives it. Harmless after step 2 (a correct password wins anyway), but the cleanup belongs in the same PR.

## 7. `profile/update` uses the same counter

The change-password flow calls `recordFailedPasswordAttempt` for a wrong current-password. Apply the same per-IP dimension there, or a failed change-password extends the login lock for an attacker already inside. Same helper, no new concept.

## 8. Verify

1. Five wrong passwords on IP-A → IP-A cooled. From IP-B a correct password still signs in.
2. Correct password on IP-A → signs in (the lock does not gate it).
3. Wrong password on a fresh IP → that IP cools 24h and the recovery page blocks further guesses.
4. Google sign-in works while an IP cooldown is active.
5. Twenty account-wide failures spread over many IPs → account backstop fires.
6. Parallel burst of 10 wrong passwords on one IP → exactly one cooldown, counter never exceeds 5.
7. `/hi/login/recover` renders every new string.
8. `npx tsc --noEmit -p tsconfig.json` and `npx eslint` clean.

## 9. Close out

Re-read this file; if nothing new was appended, delete it.

---

## Files to touch

| File                                     | Change                                                 |
| ---------------------------------------- | ------------------------------------------------------ |
| `utils/Auth/Auth.loginCooldown.util.ts`  | split the per-IP threshold from the account backstop   |
| `utils/Auth/Auth.loginGuard.util.ts`     | `recordIpFailure`, `ipCooldownTill`, `clearIpFailures` |
| `services/RedisKey.service.ts`           | `loginFailure(ip)` key + TTL                           |
| `app/api/auth/[...nextauth]/route.ts`    | cooldown check **after** the compare; recovery marker  |
| `app/(components)/Pages/LoginClient.tsx` | route the recovery marker to the new page              |
| `app/[locale]/login/recover/page.tsx`    | **new** — the recovery form                            |
| `app/api/auth/profile/update/route.ts`   | apply the IP dimension to the current-password check   |
| `messages/*.json`                        | new strings, both locales                              |

## Accepted residual risk

- An attacker with an unlimited proxy pool can keep cooling every IP the real user tries. They still cannot guess the password, and Google sign-in remains open. Accepted because they got only 1 try! so jokes on them.
- A user with **no** Google account behind a shared NAT can be slowed by a stranger hitting that same NAT. Bounded by the 24h window, and a correct password still wins. Accepted.
