import { randomInt } from "node:crypto";
import type { Pool } from "mysql2/promise";

import type {
  UserRole,
  UserRow,
  UserStatus,
} from "../../types/User/UserRow.types";
import { getCurrentDateTime } from "../ValueFetcher/getDateTime.util";
import { generateULID } from "../generateULID.util";
import { auditLog } from "../../services/AuditLog.service";
import { setting } from "../../services/Setting.service";
import { googleProfileSchema } from "../zod/auth.valildator.zod";
import isRequestFromIndia from "./Auth.isFromIndia.util";
import {
  clearIpFailures,
  clearPasswordAttempts,
} from "./Auth.loginGuard.util";
import { clientIpBucket } from "./Auth.clientIp.util";

/** Error codes a Google identity check may return to the sign-in callback. */
export const GOOGLE_SIGNIN_ERROR_CODES = [
  "service_offline",
  "signups_closed",
  "region_error",
  "account_banned",
  "account_inactive",
  "google_identity_conflict",
  "google_email_not_gmail",
  "signin_race_retry",
] as const;

/** Only consumer Gmail addresses may use Google sign-in / sign-up. */
const GMAIL_EMAIL_SUFFIX = "@gmail.com";

export type GoogleSignInErrorCode = (typeof GOOGLE_SIGNIN_ERROR_CODES)[number];

export type GoogleSignInResult =
  | {
      ok: true;
      user: {
        id: string;
        name: string;
        email: string;
        image: string | null;
        role: UserRole;
        status: UserStatus;
        profile_completed: boolean;
      };
    }
  | { ok: false; errorCode: GoogleSignInErrorCode | null };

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
 * Runs the Google sign-in gates and upserts the account for one Google identity.
 *
 * Shared by the OAuth Google provider (`signIn` callback) and the Google One Tap
 * Credentials provider (`authorize`). Both flows must apply the exact same
 * global lock, Gmail-only domain check, signup lock, region check, account
 * status checks and linking rules. Non-`@gmail.com` Google accounts are refused
 * with `google_email_not_gmail` before any account row is read or created.
 *
 * Account-merging contract (Google ↔ password):
 *
 *     Google sign-in  →  the ONLY way a `users` row is ever created.
 *     profile/update-profile  →  the only way a `password_hash` is ever set,
 *                        and it requires an existing session.
 *
 * R1. `google_id` is the identity. It is the only thing Google proves the
 *     caller owns, so it is the sole key for "the same account".
 * R2. Email is a lookup shortcut, never proof. It lets us find the row
 *     again after an address change, and lets us link a row that carries
 *     no google_id yet. It is never sufficient on its own to take over a row.
 * R3. Google ↔ password are two credentials on ONE row.
 * R4. Linking never overwrites a set `google_id`; the UPDATE fills a NULL via
 *     COALESCE only. A set `google_id` that does not match is a refusal.
 *
 *   case                                  outcome
 *   ------------------------------------  --------------------------------
 *   google_id matches a row               sign in as that row
 *   google_id new, email on a row with a  → link: fill the NULL google_id
 *     NULL google_id                         sign in
 *   google_id new, email on a row that    → `google_identity_conflict`
 *     carries a different google_id
 *   google_id new, email unused           → create the row
 *
 * `users.email` and `users.google_id` are both UNIQUE, so the schema backs
 * R1 and R4 up independently of this code.
 */
export async function signInWithGoogleProfile(
  pool: Pool,
  reqHeaders: Headers,
  profile: unknown,
): Promise<GoogleSignInResult> {
  /* 1. Global lock — `backend:login` must be ON. The row is auto-created
     ON on first check, so sign-in stays open until a super admin turns
     the gate off in settings. */
  const globalLock = await setting.isBackendLogin(pool);
  console.log(
    `[AUTH - SIGNIN] ➤ toggle "${globalLock.name}" = ${globalLock.value}`,
  );
  if (!globalLock.value) {
    console.warn("[AUTH - SIGNIN] ✕ service_offline");
    return { ok: false, errorCode: "service_offline" };
  }

  /* 2. Parse */
  const parsed = googleProfileSchema.safeParse(profile);
  if (!parsed.success) {
    console.warn(
      `[AUTH - SIGNIN] ✕ invalid Google profile : ${JSON.stringify(
        parsed.error.flatten().fieldErrors,
      )}`,
    );
    return { ok: false, errorCode: null };
  }

  const {
    email,
    sub: googleId,
    name: googleName,
    picture: googlePicture,
  } = parsed.data;

  /* Only @gmail.com accounts are accepted through either Google flow
     (OAuth or One Tap). Workspace / non-Gmail Google accounts are refused
     before any account lookup or row creation. */
  if (!email.endsWith(GMAIL_EMAIL_SUFFIX)) {
    console.warn(`[AUTH - SIGNIN] ✕ google_email_not_gmail | ${email}`);
    return { ok: false, errorCode: "google_email_not_gmail" };
  }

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
      `SELECT id, email, full_name, google_profile_picture,
              role, status, profile_completed, cooldown_till, google_id
         FROM users
        WHERE google_id = ?
        LIMIT 1`,
      [googleId],
    );
    let googleLink = googleRows[0] ?? null;

    if (!googleLink) {
      const [emailRows] = await conn.query<UserRow[]>(
        `SELECT id, email, full_name, google_profile_picture,
                role, status, profile_completed, cooldown_till, google_id
           FROM users
          WHERE email = ?
          LIMIT 1`,
        [email],
      );
      googleLink = emailRows[0] ?? null;
    }

    /* 3b. Row found by email already carries a DIFFERENT google_id. */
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
      return { ok: false, errorCode: "google_identity_conflict" };
    }

    /* 3a. Signup lock — `backend:signup` must be ON for a new account. */
    if (!googleLink) {
      const signupGate = await setting.isBackendSignup(pool);
      console.log(
        `[AUTH - SIGNIN] ➤ toggle "${signupGate.name}" = ${signupGate.value} | new user: ${email}`,
      );
      if (!signupGate.value) {
        console.warn(`[AUTH - SIGNIN] ✕ signups_closed | ${email}`);
        return { ok: false, errorCode: "signups_closed" };
      }

      /* 4. Geo — sign-ups only. A returning user already passed this
         gate when the account was created, so a login must not depend on
         MaxMind being reachable or on where the user has since travelled. */
      if (!(await isRequestFromIndia(reqHeaders))) {
        console.warn(`[AUTH - SIGNIN] ✕ region_error | ${email}`);
        return { ok: false, errorCode: "region_error" };
      }
    }

    /* 5. Banned / inactive */
    if (googleLink) {
      if (googleLink.status === "banned") {
        console.warn(`[AUTH - SIGNIN] ✕ account_banned | ${email}`);
        return { ok: false, errorCode: "account_banned" };
      }
      if (googleLink.status === "inactive") {
        console.warn(`[AUTH - SIGNIN] ✕ account_inactive | ${email}`);
        return { ok: false, errorCode: "account_inactive" };
      }

      /* Google proves who is signing in, so a password cooldown must never
         gate it. Clear the stale password state instead. */
      await clearPasswordAttempts(conn, googleLink.id);
      await clearIpFailures(clientIpBucket(reqHeaders));

      /* A row found by email gets the Google identity attached — only a NULL
         is filled, never overwrite a set google_id. */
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
      return {
        ok: true,
        user: {
          id: googleLink.id,
          name: googleLink.full_name || googleName || "",
          email: googleLink.email,
          image: googlePicture ?? googleLink.google_profile_picture ?? null,
          role: googleLink.role,
          status: googleLink.status,
          profile_completed: Boolean(googleLink.profile_completed),
        },
      };
    }

    /* 7. New user — a Google sign-in is the only way a `users` row is ever
          created, so this branch is the registration path. */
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
      return { ok: false, errorCode: "signin_race_retry" };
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
    return {
      ok: true,
      user: {
        id: newId,
        name: displayName,
        email,
        image: googlePicture,
        role: "customer",
        status: "active",
        profile_completed: false,
      },
    };
  } catch (error: unknown) {
    console.error("[AUTH - SIGNIN] ✕ sign-in flow failed :", error);
    return { ok: false, errorCode: null };
  } finally {
    conn.release();
  }
}
