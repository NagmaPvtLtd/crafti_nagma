import { randomInt } from "node:crypto";
import NextAuth, {
  NextAuthOptions,
  DefaultSession,
  DefaultUser,
} from "next-auth";
import Google, { GoogleProfile } from "next-auth/providers/google";
import Credentials from "next-auth/providers/credentials";
import { headers } from "next/headers";
import bcrypt from "bcryptjs";

import {
  UserRow,
  UserRole,
  UserStatus,
} from "../../../../types/User/UserRow.types";
import { MyJWT } from "../../../../types/User/JWT.types";
import { getCurrentDateTime } from "../../../../utils/ValueFetcher/getDateTime.util";
import { generateULID } from "../../../../utils/generateULID.util";
import { auditLog } from "../../../../services/AuditLog.service";
import { setting } from "../../../../services/Setting.service";
import isRequestFromIndia from "../../../../utils/Auth/Auth.isFromIndia.util";
import { googleProfileSchema } from "../../../../utils/zod/auth.valildator.zod";
import { getPool } from "../../../../lib/Database/main.db";
import { credentialsSchema } from "../../../../utils/zod/auth.credentialsLogin.schemas.zod";
import {
  clearIpFailures,
  clearPasswordAttempts,
  readIpFailureState,
  readPasswordAttemptState,
  recordFailedPasswordAttempt,
  recordIpFailure,
} from "../../../../utils/Auth/Auth.loginGuard.util";
import { clientIpBucket } from "../../../../utils/Auth/Auth.clientIp.util";
import {
  SESSION_ABSOLUTE_SECONDS,
  SESSION_IDLE_SECONDS,
  sessionCutoff,
} from "../../../../utils/Auth/Auth.sessionPolicy.util";
import {
  activeCooldown,
  LOGIN_COOLDOWN_PREFIX,
  LOGIN_WRONG_PASSWORD_PREFIX,
  RECOVERY_REQUIRED,
  WRONG_PASSWORD_WARNING_AFTER,
  wrongPasswordError,
} from "../../../../utils/Auth/Auth.loginCooldown.util";

/* -------------------------------------------------------------------------- */
/*  Environment                                                               */
/* -------------------------------------------------------------------------- */

const GOOGLE_CLIENT_ID: string = process.env.GOOGLE_CLIENT_ID!;
const GOOGLE_CLIENT_SECRET: string = process.env.GOOGLE_CLIENT_SECRET!;

/* -------------------------------------------------------------------------- */
/*  Helpers                                                                   */
/* -------------------------------------------------------------------------- */

/** Characters a generated guest surname is built from — no I/O/0/1 to keep it readable. */
const GUEST_SUFFIX_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

/** Suffix length that makes a collision between two unnamed accounts unlikely. */
const GUEST_SUFFIX_LENGTH = 6;

/**
 * @brief Builds the random surname given to a customer whose Google account has no name.
 *
 * @function randomGuestSuffix
 * @description Six characters from a 32-character alphabet. `randomInt` draws with the
 *              platform CSPRNG, so two first-time sign-ins on the same second still get
 *              different names.
 *
 * @returns {string} Six uppercase letters/digits
 */
function randomGuestSuffix(): string {
  let suffix = "";

  for (let index = 0; index < GUEST_SUFFIX_LENGTH; index += 1) {
    suffix += GUEST_SUFFIX_ALPHABET[randomInt(GUEST_SUFFIX_ALPHABET.length)];
  }

  return suffix;
}

/**
 * Splits a Google display name into first and last name
 *
 * @function splitFullName
 * @description Splits on the last space so multi-word first names stay intact, and a single
 *              word becomes the first name. Google sometimes returns no display name at all
 *              (workspace accounts without a name). Storing the literal "Customer" with a
 *              NULL surname there gives every such account the same blank-looking row, so
 *              the missing name becomes "Customer" + a random six-character suffix —
 *              the customer replaces it on their first profile visit.
 *
 * @param {string} fullName - Display name from the Google profile, possibly empty
 *
 * @returns {{ firstName: string, lastName: string, fullName: string }} Parts for the `users` row;
 *          `fullName` is the display name to store
 */
function splitFullName(fullName: string): {
  firstName: string;
  lastName: string;
  fullName: string;
} {
  const trimmed = fullName.trim().replace(/\s+/g, " ");

  if (!trimmed) {
    const suffix = randomGuestSuffix();
    const guestName = `Customer ${suffix}`;
    return { firstName: "Customer", lastName: suffix, fullName: guestName };
  }

  const idx = trimmed.lastIndexOf(" ");
  if (idx === -1)
    return { firstName: trimmed, lastName: "", fullName: trimmed };

  return {
    firstName: trimmed.slice(0, idx).trim() || "Customer",
    lastName: trimmed.slice(idx + 1).trim(),
    fullName: trimmed,
  };
}

/**
 * Builds the login redirect that carries an error code
 *
 * @function loginRedirect
 * @description Returns `/login?error=<code>` so the sign-in page can show the reason a Google
 *              sign-in was refused.
 *
 * @param {string} code - Machine-readable error code (for example `service_offline`)
 *
 * @returns {string} Relative login URL with the encoded error code
 */
function loginRedirect(code: string): string {
  return `/login?error=${encodeURIComponent(code)}`;
}

/* -------------------------------------------------------------------------- */
/*  NextAuth module augmentation                                              */
/* -------------------------------------------------------------------------- */

declare module "next-auth" {
  interface Session {
    user: {
      id?: string;
      name?: string;
      email?: string;
      image?: string | null;
      role?: UserRole;
      status?: UserStatus;
      profile_completed?: boolean;
      session_id?: string | null;
    } & DefaultSession["user"];
  }

  interface User extends DefaultUser {
    id?: string;
    name?: string;
    email?: string;
    image?: string | null;
    role?: UserRole;
    status?: UserStatus;
    profile_completed?: boolean;
    session_id?: string | null;
  }
}

/* -------------------------------------------------------------------------- */
/*  NextAuth options                                                          */
/* -------------------------------------------------------------------------- */

/**
 * NextAuth configuration for Google OAuth and email/password sign-in
 *
 * @const {NextAuthOptions} authOptions
 * @description JWT sessions use `SESSION_IDLE_SECONDS` as `maxAge`; next-auth
 *              re-issues the cookie on every `GET /api/auth/session`, so a cookie
 *              in use keeps moving forward and only an idle device runs out. The
 *              `user_sessions` row carries the same idle window plus the hard
 *              `SESSION_ABSOLUTE_SECONDS` cap - see `Auth.sessionPolicy.util`. The Credentials provider
 *              validates the body with `credentialsSchema` and rejects banned, inactive or
 *              password-less accounts with typed errors; the Google provider runs geo, global
 *              lock, profile, signup lock and account-status gates in `signIn`, then upserts the
 *              `users` row. The `jwt` callback re-reads the user from `users` on every token
 *              touch so role, status and `profile_completed` stay fresh, and `session` copies
 *              those claims onto the session user.
 */
const authOptions: NextAuthOptions = {
  session: { strategy: "jwt", maxAge: SESSION_IDLE_SECONDS },

  providers: [
    Google({
      clientId: GOOGLE_CLIENT_ID,
      clientSecret: GOOGLE_CLIENT_SECRET,
      authorization: {
        params: {
          prompt: "select_account",
          access_type: "offline",
          response_type: "code",
        },
      },
    }),

    Credentials({
      name: "Email & Password",
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" },
      },

      /**
       * Return contract:
       *  - valid user  → return user object (NextAuth signs in)
       *  - banned / inactive / no password → throw typed error so NextAuth
       *    surfaces it as `?error=<code>` on /login
       *  - wrong password near the limit → throw an attempt warning
       *  - wrong password from a locked IP/account → throw `RECOVERY_REQUIRED`,
       *    which the login form turns into the recovery page
       *  - any other failure → return null (becomes generic CredentialsSignin)
       */
      async authorize(credentials) {
        try {
          const parsed = credentialsSchema.safeParse(credentials);
          if (!parsed.success) return null;

          const { email, password } = parsed.data;
          const pool = await getPool();
          const conn = await pool.getConnection();

          try {
            const [rows] = await conn.query<UserRow[]>(
              `SELECT id, first_name, last_name, full_name, email,
                      password_hash, google_profile_picture,
                      role, status, profile_completed, cooldown_till
                 FROM users
                WHERE email = ?
                LIMIT 1`,
              [email],
            );

            if (!Array.isArray(rows) || rows.length === 0) return null;

            const dbUser = rows[0];

            /* ---- banned ---- */
            if (dbUser.status === "banned") {
              throw new Error("account_banned");
            }

            /* ---- inactive ---- */
            if (dbUser.status === "inactive") {
              throw new Error("account_inactive");
            }

            /* ---- no password set (Google-only account) ---- */
            if (!dbUser.password_hash) {
              throw new Error("password_not_set");
            }

            /* ---- cooldown gates further guesses, never the correct one ---- */
            /* The IP holds the lock, the account only holds a high backstop
               (ticket N5). Nothing here returns early before `bcrypt.compare`:
               skipping the compare on a cooled-down address would let a
               stranger's five guesses lock out a real customer behind the same
               NAT, which is the bug this design removes. */
            const ip = clientIpBucket(await headers());
            const ipState = await readIpFailureState(ip);
            const accountCooling = activeCooldown(dbUser.cooldown_till);

            /* ---- password check ---- */
            /* bcrypt blocks the event loop for ~250 ms. Read the failure counter
               first (one autocommit SELECT), so the hash runs with no connection
               checked out and no lock held — a burst of sign-ins no longer pins
               the pool on a transaction nobody can use until the hashing ends. */
            const attemptPlan = await readPasswordAttemptState(pool, dbUser.id);
            if (!attemptPlan) return null;

            const valid = await bcrypt.compare(password, dbUser.password_hash);

            if (!valid) {
              /* Wrong guess: count it against the account backstop and against
                 this IP, then decide whether either one is now locked. */
              const accountResult = await recordFailedPasswordAttempt(
                conn,
                dbUser.id,
                attemptPlan,
              );
              if (!accountResult) return null;

              const ipResult = await recordIpFailure(ip);

              const coolingTill =
                ipResult.cooldownTill ??
                ipState.cooldownTill ??
                accountResult.cooldownTill ??
                accountCooling;

              if (coolingTill) {
                console.warn(
                  `[AUTH - CREDENTIALS] ✕ recovery required | pwd_lock | ip=${ip ?? "none"}`,
                );
                throw new Error(RECOVERY_REQUIRED);
              }

              /* The warning counts what this address has used, because that is
                 the counter the next guess will trip. */
              const used = ip ? ipResult.failures : accountResult.attempts;
              if (used >= WRONG_PASSWORD_WARNING_AFTER) {
                throw new Error(wrongPasswordError(used));
              }
              return null;
            }

            /* A good password ends the streak and lifts both locks — a correct
               password always wins, even from a cooled address. */
            await clearPasswordAttempts(conn, dbUser.id);
            await clearIpFailures(ip);

            return {
              id: dbUser.id,
              name: dbUser.full_name ?? dbUser.first_name ?? "",
              email: dbUser.email,
              image: dbUser.google_profile_picture ?? null,
              role: dbUser.role,
              status: dbUser.status,
              profile_completed: Boolean(dbUser.profile_completed),
            };
          } finally {
            conn.release();
          }
        } catch (err) {
          if (
            err instanceof Error &&
            ([
              "account_banned",
              "account_inactive",
              "password_not_set",
            ].includes(err.message) ||
              err.message === RECOVERY_REQUIRED ||
              err.message.startsWith(LOGIN_COOLDOWN_PREFIX) ||
              err.message.startsWith(LOGIN_WRONG_PASSWORD_PREFIX))
          ) {
            throw err;
          }
          console.error("[AUTH - CREDENTIALS] error:", err);
          return null;
        }
      },
    }),
  ],

  pages: { signIn: "/login", error: "/login" },

  events: {
    async signOut({ token }) {
      const t = token as MyJWT;
      if (!t.id || !t.session_id) return;

      try {
        const pool = await getPool();
        await pool.execute(
          `DELETE FROM user_sessions
            WHERE user_id = ? AND session_id = ?`,
          [t.id, t.session_id],
        );
      } catch (err) {
        console.error("[AUTH - SIGNOUT] session cleanup failed:", err);
      }
    },
  },

  callbacks: {
    /**
     * Gate order (Google only — Credentials already validated in authorize):
     *
     *   1. Global lock     — backend:login           → `service_offline`
     *                         (gate OFF; `getBackendSetting` above creates the
     *                          row with its default ON, so open by default)
     *   2. Zod parse       — malformed Google data   → silent `false`
     *   3. Resolve identity— `google_id`, then email → see the account rules below
     *     3a. Foreign link — email owns another     → `google_identity_conflict`
     *                         google_id
     *     3b. Signup lock  — backend:signup          → `signups_closed`
     *                         (gate OFF; only fires when the user does not exist)
     *     3c. Geo          — outside India           → `region_error`
     *                         (SIGN-UPS ONLY — a returning user is not re-checked)
     *   4. Ban / inactive  — status checks           → `account_banned` / `account_inactive`
     *   5. Cooldown        — NOT enforced for Google: a password lock must never
     *                         gate an OAuth sign-in, and the successful sign-in
     *                         clears it
     *   6. Upsert          — refresh existing / create new
     *
     * ---------------------------------------------------------------------
     * Account-merging rules (Google ↔ password). These are the contract; the
     * code below implements them and must not drift from them.
     *
     * Account creation model — this is what makes the rules simple:
     *
     *     Google sign-in  →  the ONLY way a `users` row is ever created.
     *     profile/update-profile  →  the only way a `password_hash` is ever set,
     *                        and it requires an existing session.
     *
     * So there is no "sign up with email + password" flow, and therefore no
     * second, password-owned account that a Google sign-in could collide with.
     *
     * R1. `google_id` is the identity. It is the only thing Google proves the
     *     caller owns, so it is the sole key for "the same account".
     *
     * R2. Email is a lookup shortcut, never proof. It lets us find the row
     *     again after an address change, and lets us link a row that carries
     *     no google_id yet. It is never sufficient on its own to take over a
     *     row.
     *     `email_verified` stays TRUE by policy (there is no mail provider
     *     yet), so it cannot be used as proof either.
     *
     * R3. Google ↔ password are two credentials on ONE row — the intended
     *     path, not a merge. Sign in with Google, set a password in
     *     `profile/update-profile`, and that row now accepts both. Nothing to merge.
     *
     * R4. Linking never overwrites a set `google_id`. The UPDATE below fills a
     *     NULL via COALESCE only. A set `google_id` that does not match the
     *     current caller is a refusal, never a takeover.
     *
     * What that means in practice:
     *
     *   case                                  outcome
     *   ------------------------------------  --------------------------------
     *   google_id matches a row               sign in as that row
     *   google_id new, email on a row with a  → link: fill the NULL google_id
     *     NULL google_id                         (row created before this
     *                                             rule), sign in
     *   google_id new, email on a row that    → `google_identity_conflict`
     *     carries a different google_id          (email reassigned, or a
     *                                             hand-edited row)
     *   google_id new, email unused           → create the row
     *
     * `users.email` and `users.google_id` are both UNIQUE, so the schema backs
     * R1 and R4 up independently of this code.
     * ---------------------------------------------------------------------
     */
    async signIn({ account, profile }) {
      /* ---- Credentials: already vetted in authorize() ---- */
      if (account?.provider === "credentials") {
        /* Login gate: `backend:login` OFF blocks password sign-in too.
           The row is auto-created ON on first check, so this only refuses
           after a super admin turns the gate off in settings. */
        const loginGatePool = await getPool();
        const loginGate = await setting.isBackendLogin(loginGatePool);
        console.log(
          `[AUTH - SIGNIN] ➤ toggle "${loginGate.name}" = ${loginGate.value}`,
        );
        if (!loginGate.value) {
          console.warn("[AUTH - SIGNIN] ✕ service_offline");
          return loginRedirect("service_offline");
        }
        return true;
      }

      /* ---- Google ---- */
      if (account?.provider !== "google") return false;

      const pool = await getPool();
      const reqHeaders = await headers();

      /* 1. Global lock — `backend:login` must be ON. The row is auto-created
         ON on first check, so sign-in stays open until a super admin turns
         the gate off in settings. */
      const globalLock = await setting.isBackendLogin(pool);
      console.log(
        `[AUTH - SIGNIN] ➤ toggle "${globalLock.name}" = ${globalLock.value}`,
      );
      if (!globalLock.value) {
        console.warn("[AUTH - SIGNIN] ✕ service_offline");
        return loginRedirect("service_offline");
      }

      /* 2. Parse */
      const parsed = googleProfileSchema.safeParse(profile);
      if (!parsed.success) {
        console.warn(
          `[AUTH - SIGNIN] ✕ invalid Google profile : ${JSON.stringify(
            parsed.error.flatten().fieldErrors,
          )}`,
        );
        return false;
      }

      const {
        email,
        sub: googleId,
        name: googleName,
        picture: googlePicture,
      } = parsed.data;

      /* `displayName` carries the "Customer XXXXXX" fallback for a Google
         account with no name; the raw `googleName` is what the existing-user
         update writes, so a missing name never wipes one already stored. */
      const {
        firstName,
        lastName,
        fullName: displayName,
      } = splitFullName(googleName);
      const now = getCurrentDateTime();

      const conn = await pool.getConnection();

      try {
        /* 3. Resolve identity — see the account rules at the top of this
              handler. Two keys, checked in this order:
                a) google_id — the only proof of possession Google gives us,
                               and the one that decides which row is ours.
                b) email     — the same row after an address change, or a row
                               that has no google_id stored yet.
              A row found by email only ever gets its google_id `NULL` filled
              in. Linking never overwrites a google_id that is already set. */
        const [googleRows] = await conn.query<UserRow[]>(
          `SELECT id, email, role, status, cooldown_till, google_id
             FROM users
            WHERE google_id = ?
            LIMIT 1`,
          [googleId],
        );
        let googleLink = googleRows[0] ?? null;

        if (!googleLink) {
          const [emailRows] = await conn.query<UserRow[]>(
            `SELECT id, email, role, status, cooldown_till, google_id
               FROM users
              WHERE email = ?
              LIMIT 1`,
            [email],
          );
          googleLink = emailRows[0] ?? null;
        }

        /* 3b. Row found by email already carries a DIFFERENT google_id.
                Your model creates accounts through Google only, so the row
                under this email was made by some Google account — and it is
                not the one signing in now. Refuse: attaching would mean the
                current Google holder inheriting the other person's account.
                Not expected in normal operation; it means an email was
                reassigned, or a row was hand-edited. */
        if (
          googleLink &&
          googleLink.google_id &&
          googleLink.google_id !== googleId
        ) {
          console.warn(
            `[AUTH - SIGNIN] ✕ identity_conflict | ${email} | row already linked to another google_id | row ${googleLink.id}`,
          );
          try {
            await auditLog.log(pool, {
              userId: googleLink.id,
              action: "LOGIN",
              entityType: "USER",
              entityId: googleLink.id,
              description: `Google sign-in refused: ${email} is already linked to a different Google account.`,
              metadata: { email, googleIdAttempted: googleId },
            });
          } catch {
            /* audit must never break sign-in */
          }
          return loginRedirect("google_identity_conflict");
        }

        /* 3a. Signup lock — `backend:signup` must be ON for a new account.
            The row is auto-created ON on first check, so sign-ups stay open
            until a super admin turns the gate off in settings. */
        if (!googleLink) {
          const signupGate = await setting.isBackendSignup(pool);
          console.log(
            `[AUTH - SIGNIN] ➤ toggle "${signupGate.name}" = ${signupGate.value} | new user: ${email}`,
          );
          if (!signupGate.value) {
            console.warn(`[AUTH - SIGNIN] ✕ signups_closed | ${email}`);
            return loginRedirect("signups_closed");
          }

          /* 4. Geo — sign-ups only. A returning user already passed this
             gate when the account was created, so a login must not depend on
             MaxMind being reachable or on where the user has since travelled. */
          if (!(await isRequestFromIndia(reqHeaders))) {
            console.warn(`[AUTH - SIGNIN] ✕ region_error | ${email}`);
            return loginRedirect("region_error");
          }
        }

        /* 5. Banned / inactive */
        if (googleLink) {
          if (googleLink.status === "banned") {
            console.warn(`[AUTH - SIGNIN] ✕ account_banned | ${email}`);
            return loginRedirect("account_banned");
          }
          if (googleLink.status === "inactive") {
            console.warn(`[AUTH - SIGNIN] ✕ account_inactive | ${email}`);
            return loginRedirect("account_inactive");
          }

          const cooling = activeCooldown(googleLink.cooldown_till);

          /* Deliberate: Google proves who is signing in, so a password cooldown
             must never gate it. Blocking here would hand a stranger a way to
             lock the owner out of every sign-in method at once — the exact
             denial-of-service this design exists to prevent. Clear the stale
             password state instead, so the account does not walk in carrying a
             lock it no longer needs. */
          if (cooling) {
            console.log(
              `[AUTH - SIGNIN] ➤ google bypasses password cooldown | ${email}`,
            );
          }
          await clearPasswordAttempts(conn, googleLink.id);
          await clearIpFailures(clientIpBucket(reqHeaders));

          /* A row found by email gets the Google identity attached — it
             was created by a Google sign-in, so this is linking the same
             person, not a merge. Only a NULL is filled. A google_id that is
             already set is never overwritten, so this statement can never
             move an identity from one row to another. */
          await conn.query(
            `UPDATE users
                SET google_id = COALESCE(google_id, ?),
                    google_profile_picture = ?,
                    full_name = COALESCE(NULLIF(?, ''), full_name),
                    email_verified = TRUE,
                    updated_at = ?
              WHERE id = ?`,
            [googleId, googlePicture, googleName, now, googleLink.id],
          );

          console.log(`[AUTH - SIGNIN] >_ existing user | ${email}`);
          return true;
        }

        /* 7. New user — a Google sign-in is the only way a `users` row is ever
              created, so this branch is the registration path. Reaching it
              means step 3 found no row for this google_id and no row for this
              email. `users.email` is UNIQUE, so two concurrent first-time
              sign-ins cannot both insert; the loser is handled below. */
        const newId = generateULID({
          prefix: "user",
          separator: "_",
          maxLength: 40,
        });

        try {
          await conn.query(
            `INSERT INTO users (
              id, first_name, last_name, full_name,
              email, phone, google_id, google_profile_picture,
              email_verified, role, status,
              profile_completed, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, TRUE, 'customer', 'active', FALSE, ?)`,
            [
              newId,
              firstName,
              lastName || null,
              displayName,
              email,
              null,
              googleId,
              googlePicture,
              now,
            ],
          );
        } catch (insertError: unknown) {
          /* Only the UNIQUE(email) collision is expected here; anything else
             must keep bubbling to the handler's catch. */
          if (
            !(insertError instanceof Error) ||
            !/duplicate entry/i.test(insertError.message)
          ) {
            throw insertError;
          }

          /* Step 3 already ruled out a row under this email, so a collision
             here means a concurrent first sign-in took it between the SELECT
             and this INSERT. Both hold the same Google identity, so the right
             answer is "ask again", not "refuse". */
          console.warn(
            `[AUTH - SIGNIN] ✕ concurrent_signup | ${email} | google_id ${googleId}`,
          );
          try {
            await auditLog.log(pool, {
              userId: newId,
              action: "LOGIN",
              entityType: "USER",
              entityId: newId,
              description: `Google sign-in raced another sign-in for ${email}; the account now exists, retry to use it.`,
              metadata: { email, googleId },
            });
          } catch {
            /* audit must never break sign-in */
          }
          return loginRedirect("signin_race_retry");
        }

        try {
          await auditLog.log(pool, {
            userId: newId,
            action: "CREATE",
            entityType: "USER",
            description: `New user registered via Google OAuth. [email=${email}]`,
          });
        } catch {
          /* audit must never break sign-in */
        }

        console.log(`[AUTH - SIGNIN] >_ new user created | ${email}`);
        return true;
      } catch (error: unknown) {
        console.error("[AUTH - SIGNIN] ✕ sign-in flow failed :", error);
        return false;
      } finally {
        conn.release();
      }
    },

    async jwt({ token, user, account, profile, trigger }) {
      const t = token as MyJWT;

      let emailToCheck: string | null = null;

      if (account?.provider === "google" && profile) {
        const gp = profile as GoogleProfile;
        emailToCheck = gp.email ?? null;
      }
      if (user?.email) emailToCheck = user.email;
      if (trigger === "update" && t.email) emailToCheck = t.email;

      if (!emailToCheck) {
        /* No sign-in context: rebuild the claims only when the DB says this
           token is out of date, so a role a demotion took away cannot live on
           for six months. One primary-key read keeps this cheap on the hot
           path; a token minted before the migration carries no version and so
           refreshes once. */
        const targetId = t.id;
        if (!targetId) return t;

        const versionPool = await getPool();
        const [versionRows] = await versionPool.query<UserRow[]>(
          `SELECT role_version FROM users WHERE id = ? LIMIT 1`,
          [targetId],
        );

        const dbVersion = Number(versionRows[0]?.role_version ?? 0);
        if (versionRows.length > 0 && t.role_version === dbVersion) return t;

        /* Version moved — fall through and rebuild the claims. A row that is
           gone leaves the token as it is: its session rows went with it, so
           the guard refuses it on its own. */
        emailToCheck = t.email ?? null;
        if (!emailToCheck) return t;
      }

      const pool = await getPool();
      const conn = await pool.getConnection();

      try {
        const [rows] = await conn.query<UserRow[]>(
          `SELECT id, first_name, last_name, full_name, email,
                  google_profile_picture,
                  role, status, profile_completed, role_version
             FROM users
            WHERE email = ?`,
          [emailToCheck],
        );

        if (Array.isArray(rows) && rows.length > 0) {
          const dbUser = rows[0];
          t.id = dbUser.id ?? t.id;
          t.name = dbUser.full_name ?? t.name ?? "";
          t.email = dbUser.email ?? emailToCheck;
          t.image = dbUser.google_profile_picture ?? null;
          t.role = dbUser.role ?? "customer";
          t.status = dbUser.status ?? "active";
          t.profile_completed = Boolean(dbUser.profile_completed);
          t.role_version = Number(dbUser.role_version ?? 0);

          if (account) {
            const sessionId = generateULID({
              prefix: "sess",
              maxLength: 40,
            });
            const now = getCurrentDateTime();

            /* Prune on activity, not on age alone. A device someone used this
               morning must not be signed out because it was signed in seven
               months ago - that was the bug, and it fired inside somebody
               else's sign-in. Both windows are checked here so the table
               never grows a row the guard is about to refuse anyway. */
            await conn.execute(
              `DELETE FROM user_sessions
                WHERE user_id = ?
                  AND (last_seen_at < ? OR created_at < ?)`,
              [
                dbUser.id,
                sessionCutoff(SESSION_IDLE_SECONDS),
                sessionCutoff(SESSION_ABSOLUTE_SECONDS),
              ],
            );
            await conn.execute(
              `INSERT INTO user_sessions (user_id, session_id, created_at, last_seen_at)
               VALUES (?, ?, ?, ?)`,
              [dbUser.id, sessionId, now, now],
            );
            t.session_id = sessionId;
          }
        }
      } catch (err) {
        console.error("[AUTH - JWT] error:", err);
      } finally {
        conn.release();
      }

      return t;
    },

    async session({ session, token }) {
      const t = token as MyJWT;
      if (session.user) {
        session.user.id = t.id;
        session.user.name = t.name;
        session.user.email = t.email;
        session.user.image = t.image ?? null;
        session.user.role = t.role ?? "customer";
        session.user.status = t.status ?? "active";
        session.user.profile_completed = Boolean(t.profile_completed);
        session.user.session_id = t.session_id ?? null;
      }
      return session;
    },

    async redirect({ url, baseUrl }) {
      /* A relative callback is the page the visitor was reading before signing
         in (`/collection/…?variant=…`), so it is resolved against this site.
         An absolute one must stay on this origin; anything else goes home. */
      if (url.startsWith("/") && !url.startsWith("//")) {
        return `${baseUrl}${url}`;
      }
      if (url.startsWith(baseUrl)) return url;
      return baseUrl + "/";
    },
  },
};

/**
 * NextAuth catch-all GET handler (sign-in page, callback and session lookups)
 *
 * @async
 * @function GET
 * @description Delegates to the NextAuth handler built from `authOptions`. This route has no
 *              guard of its own; the providers and callbacks decide who may sign in.
 *
 * @param {Request} req - The incoming NextAuth request
 *
 * @returns {Promise<Response>} NextAuth response (redirect, JSON session or error page)
 *
 * @description Workflow:
 *   1. NextAuth parses the action from the catch-all path
 *   2. Google sign-in runs the `signIn` gate chain (global lock, profile parse,
 *      signup lock, geo ON SIGN-UP ONLY, banned/inactive) and upserts the `users` row
 *   3. Credentials sign-in runs `authorize` (schema, status, password compare)
 *   4. The `jwt` callback refreshes the token from `users`
 *   5. The `session` callback copies the claims onto `session.user`
 *   6. Refusals redirect to `/login?error=<code>`
 */

/**
 * NextAuth catch-all POST handler (credentials submit and callback POSTs)
 *
 * @async
 * @function POST
 * @description Delegates to the same NextAuth handler as `GET`. Credentials submissions are
 *              validated in the provider's `authorize`; Google callbacks run the `signIn`
 *              gate chain. No separate auth guard exists on this route.
 *
 * @param {Request} req - The incoming NextAuth request
 *
 * @returns {Promise<Response>} NextAuth response (redirect, JSON session or error page)
 *
 * @description Workflow:
 *   1. NextAuth parses the action from the catch-all path
 *   2. Credentials submissions are validated by `credentialsSchema` inside `authorize`
 *   3. Banned, inactive or password-less accounts raise typed errors and surface as
 *      `?error=<code>` on `/login`
 *   4. Successful sign-ins are signed into a JWT session
 *   5. Refusals redirect to `/login?error=<code>`
 */
const handler = NextAuth(authOptions);
export { handler as GET, handler as POST };
export { authOptions };
