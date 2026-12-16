import { NextRequest, NextResponse } from "next/server";
import { headers } from "next/headers";
import bcrypt from "bcryptjs";
import { requireRole } from "../../../../../utils/Auth/Auth.requireRole.util";
import { profileUpdateSchema } from "../../../../../utils/zod/auth.profile.zod";
import { getPool } from "../../../../../lib/Database/main.db";
import { UserRow } from "../../../../../types/User/UserRow.types";
import { isValidIndianMobile } from "../../../../../utils/Auth/Auth.phone.util";
import { checkNewPassword } from "../../../../../utils/Auth/Auth.passwordPolicy.util";
import { getCurrentDateTime } from "../../../../../utils/ValueFetcher/getDateTime.util";
import { auditLog } from "../../../../../services/AuditLog.service";
import {
  clearIpFailures,
  clearPasswordAttempts,
  readIpFailureState,
  readPasswordAttemptState,
  recordFailedPasswordAttempt,
  recordIpFailure,
} from "../../../../../utils/Auth/Auth.loginGuard.util";
import {
  activeCooldown,
  loginCooldownMessage,
} from "../../../../../utils/Auth/Auth.loginCooldown.util";
import { clientIpBucket } from "../../../../../utils/Auth/Auth.clientIp.util";

/**
 * Builds the 429 that reports an active password cooldown, with `Retry-After`.
 *
 * @function cooldownResponse
 * @param {Date} till - Moment the cooldown ends
 *
 * @returns {NextResponse} 429 response carrying the wait sentence
 */
function cooldownResponse(till: Date): NextResponse {
  return NextResponse.json(
    { error: loginCooldownMessage(till) },
    {
      status: 429,
      headers: {
        "Retry-After": String(
          Math.max(1, Math.ceil((till.getTime() - Date.now()) / 1000)),
        ),
      },
    },
  );
}

/* -------------------------------------------------------------------------- */
/*  POST /api/auth/profile/update-profile                                     */
/* -------------------------------------------------------------------------- */

/**
 * Updates the signed-in customer's profile, including an optional password change.
 *
 * @async
 * @function POST
 * @description Validates the body with `profileUpdateSchema` (required name, phone, address,
 *              city, state and 6-digit pincode; company, GSTIN and password are optional) and
 *              writes the caller's own `users` row. `profile_completed` is computed from
 *              every mandatory profile field and is only true when all are filled.
 *              A password change requires the current password when one already exists, is
 *              compared with bcrypt, and is stored as a bcrypt hash with cost 12.
 *              A password change revokes the account's other device sessions and keeps
 *              the current device signed in.
 *              The phone is stored as `+91XXXXXXXXXX` (see `Auth.phone.util`), so the same
 *              value can be shown, dialled and sent to WhatsApp without the reader re-adding
 *              the country code.
 *              `phone_verified` becomes true only for a valid new Indian mobile, false when the
 *              phone is cleared, and otherwise keeps its stored value.
 *
 * @param {NextRequest} req - The incoming HTTP request with a JSON body
 * @body {string} first_name - First name (1-100 chars)
 * @body {string} last_name - Last name (1-100 chars)
 * @body {string} phone - Indian mobile (6-9 + 9 digits), with or without `+91`; stored as
 *                       `+91XXXXXXXXXX`
 * @body {string} address_line_1 - Address line 1 (1-255 chars)
 * @body {string} address_line_2 - Address line 2 (1-255 chars)
 * @body {string} landmark - Landmark (1-255 chars)
 * @body {string} city - City (1-100 chars)
 * @body {string} state - State (1-100 chars)
 * @body {string} postal_code - 6-digit Indian pincode, first digit 1-9
 * @body {string} [company_name] - Company name (optional, max 255, default: "")
 * @body {string} [gstin] - GSTIN (optional, uppercased, state code + mod-36 check digit validated,
 *                          default: "")
 * @body {string} [upi_id] - Refund UPI ID (optional, max 100, default: "")
 * @body {string} [currentPassword] - Required when changing a password that already exists
 * @body {string} [newPassword] - New password: min 8 chars, not a known breached password and
 *                               not the account's own email or name
 * @body {string} [confirmPassword] - Must match `newPassword`
 *
 * @returns {Promise<NextResponse>} JSON response with:
 *   - ok: `true` once the profile is saved
 *
 * @throws {400} `invalid_input` (schema details), `current_password_required`,
 *               `invalid_current_password`
 * @throws {429} Password verification cooldown (per IP, or the account backstop) with
 *               `Retry-After`
 * @throws {401} Unauthorized - No session, role below customer, or session without a user id
 * @throws {403} Forbidden - Account not active or no role assigned
 * @throws {404} `user_not_found` - The session id no longer exists in `users`
 * @throws {500} `server_error` - Database failure while reading `users` or while the
 *               profile / session transaction runs; the transaction is rolled back first,
 *               so nothing is written when this is returned
 *
 * @description Workflow:
 *   1. Initialize the customer guard (session, active status, role rank)
 *   2. Read the trusted user id from the session and return 401 when it is missing
 *   3. Parse the JSON body and validate it with `profileUpdateSchema`
 *   4. Initialize the database pool and take a connection
 *   5. Load the stored `password_hash`, `phone`, `phone_verified` and the name/email the
 *      password policy compares against, returning 404 if absent
 *   6. Reject a new password that is (or contains) the account's own email or name — the
 *      browser form runs the same check, the route is the authority
 *   7. When a new password is set: require the current password if a hash exists, verify
 *      with `bcrypt.compare`, record a failure against the account backstop and this IP's
 *      counter, and only then enforce the cooldown; a correct password always wins. The
 *      new hash is `bcrypt.hash(..., 12)`
 *   8. Derive `full_name` from first and last name
 *   9. Derive `phone_verified`: true for a valid Indian mobile, false when cleared, else keep
 *   10. Timestamp the update with `getCurrentDateTime`
 *   11. Begin the transaction; bcrypt and the attempt counters have already run, so no
 *       row lock is held while hashing
 *   12. Update the profile columns on `users` (empty values stored as `NULL`)
 *   13. On a password change, delete every other row from `user_sessions` while keeping
 *       the current device's row; a legacy token without a session id clears them all
 *   14. Commit, so the profile columns and the session revoke land together or not at all
 *   15. Write an UPDATE / USER audit entry listing the changed `phone` / `password` fields,
 *       outside the transaction and swallowing any audit error
 *   16. Return 200 response with `{ ok: true }`
 *   17. Roll back the transaction and release the connection on error
 */
export async function POST(req: NextRequest) {
  /* ---- auth ---- */
  const guard = await requireRole(["customer"], {
    label: "POST /api/auth/profile/update-profile",
  });
  if (!guard.ok) return guard.response;

  const userId = guard.session.user.id;
  if (!userId) {
    console.warn("[PROFILE - UPDATE] ✕ session has no user id");
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  /* ---- input ---- */
  const json = await req.json().catch(() => null);
  const parsed = profileUpdateSchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "invalid_input",
        details: parsed.error.flatten().fieldErrors,
      },
      { status: 400 },
    );
  }

  const data = parsed.data;

  /* ---- db ---- */
  const pool = await getPool();
  const conn = await pool.getConnection();

  try {
    /* ---- fetch current user ---- */
    const [rows] = await conn.query<UserRow[]>(
      `SELECT id, email, first_name, last_name, password_hash, phone,
              phone_verified, cooldown_till, upi_id
         FROM users
        WHERE id = ?
        LIMIT 1`,
      [userId],
    );

    if (!Array.isArray(rows) || rows.length === 0) {
      return NextResponse.json({ error: "user_not_found" }, { status: 404 });
    }

    const dbUser = rows[0];

    /* ---- password policy, account-aware half (optional) ---- */
    /* `profileUpdateSchema` already checked length and the breached-password
       list. Only the route knows who the password belongs to, so the
       "not your own email or name" half runs here and reports through the
       same `details.newPassword` shape the browser form understands. */
    if (data.newPassword) {
      const policyError = checkNewPassword(data.newPassword, {
        email: dbUser.email,
        firstName: dbUser.first_name,
        lastName: dbUser.last_name,
      });

      if (policyError) {
        return NextResponse.json(
          {
            error: "invalid_input",
            details: { newPassword: [policyError] },
          },
          { status: 400 },
        );
      }
    }

    /* ---- password change (optional) ---- */
    let passwordHash = dbUser.password_hash;
    const wantsPasswordChange = Boolean(data.newPassword);

    if (wantsPasswordChange) {
      if (dbUser.password_hash) {
        if (!data.currentPassword) {
          return NextResponse.json(
            { error: "current_password_required" },
            { status: 400 },
          );
        }

        /* Same shape as the login route: read the counters on autocommit
           queries, then verify outside the transaction, because bcrypt holds the
           event loop for ~250 ms and the row lock would be held with no progress
           (ticket M11).

           The cooldown is never checked before the compare (ticket N5): a
           correct current password must still work, otherwise a stranger's
           failed logins would also freeze the owner's password change. */
        const ip = clientIpBucket(await headers());
        const ipState = await readIpFailureState(ip);
        const accountCooling = activeCooldown(dbUser.cooldown_till);

        const attemptPlan = await readPasswordAttemptState(pool, dbUser.id);

        const ok = await bcrypt.compare(
          data.currentPassword,
          dbUser.password_hash,
        );
        if (!ok) {
          const accountResult = await recordFailedPasswordAttempt(
            conn,
            dbUser.id,
            attemptPlan ?? undefined,
          );
          const ipResult = await recordIpFailure(ip);

          const coolingTill =
            ipResult.cooldownTill ??
            ipState.cooldownTill ??
            accountResult?.cooldownTill ??
            accountCooling;

          if (coolingTill) return cooldownResponse(coolingTill);

          return NextResponse.json(
            { error: "invalid_current_password" },
            { status: 400 },
          );
        }

        await clearPasswordAttempts(conn, dbUser.id);
        await clearIpFailures(ip);
      }
      passwordHash = await bcrypt.hash(data.newPassword!, 12);
    }

    /* ---- derived fields ---- */
    const fullName = `${data.first_name} ${data.last_name}`.trim();

    /* phone_verified: only flip TRUE when the phone is a valid Indian
       mobile AND it changed to a new valid number. If the phone is
       cleared, reset to FALSE.

       TODO(phone-verification): there is no OTP flow yet, so a saved phone is
       trusted on shape alone and the badge in the profile UI claims a check
       that never happened. Keep the optimistic TRUE until an SMS/WhatsApp OTP
       verification route exists; then this flag must only be set by the
       verification callback, and changing the number must reset it to FALSE.
       Decision on ticket 10-M4-phone-verified-unverified. */
    const phoneChanged = (dbUser.phone ?? "") !== data.phone;
    const phoneIsValid = data.phone !== "" && isValidIndianMobile(data.phone);

    const phoneVerified = phoneIsValid
      ? true
      : data.phone === ""
        ? false
        : Boolean(dbUser.phone_verified);

    const profileCompleted = [
      data.first_name,
      data.last_name,
      data.phone,
      data.address_line_1,
      data.address_line_2,
      data.landmark,
      data.city,
      data.state,
      data.postal_code,
    ].every((value) => value.trim().length > 0);

    const now = getCurrentDateTime();

    /* ---- write: profile and session revoke in one transaction ---- */
    /* Both writes must land together. A committed password with a failed
       session revoke leaves the other devices signed in while the shopper is
       told the request failed. bcrypt (and the attempt counters, which open
       their own transaction) have already run, so no row lock is held while
       hashing. */
    await conn.beginTransaction();

    /* ---- update ---- */
    await conn.query(
      `UPDATE users
          SET first_name        = ?,
              last_name         = ?,
              full_name         = ?,
              phone             = ?,
              phone_verified    = ?,
              address_line_1    = ?,
              address_line_2    = ?,
              landmark          = ?,
              city              = ?,
              state             = ?,
              postal_code       = ?,
              company_name      = ?,
              gstin             = ?,
              upi_id            = ?,
              password_hash     = ?,
              profile_completed = ?,
              updated_at        = ?
        WHERE id = ?`,
      [
        data.first_name,
        data.last_name || null,
        fullName || null,
        data.phone || null,
        phoneVerified,
        data.address_line_1 || null,
        data.address_line_2 || null,
        data.landmark || null,
        data.city || null,
        data.state || null,
        data.postal_code || null,
        data.company_name || null,
        data.gstin || null,
        data.upi_id || null,
        passwordHash,
        profileCompleted,
        now,
        dbUser.id,
      ],
    );

    if (wantsPasswordChange) {
      const currentSessionId = guard.session.user.session_id;
      if (currentSessionId) {
        await conn.query(
          `DELETE FROM user_sessions
            WHERE user_id = ? AND session_id <> ?`,
          [dbUser.id, currentSessionId],
        );
      } else {
        await conn.query(`DELETE FROM user_sessions WHERE user_id = ?`, [
          dbUser.id,
        ]);
      }
    }

    await conn.commit();

    /* ---- audit ---- */
    /* After the commit and outside the transaction: an audit row must never
       roll back a profile the shopper was told was saved. */
    try {
      const changes: string[] = [];
      if (phoneChanged) changes.push("phone");
      if ((dbUser.upi_id ?? "") !== data.upi_id) changes.push("upi_id");
      if (wantsPasswordChange)
        changes.push(dbUser.password_hash ? "password" : "password (set)");

      await auditLog.log(pool, {
        userId: dbUser.id,
        action: "UPDATE",
        entityType: "USER",
        description: `Profile updated. [id=${dbUser.id}${
          changes.length ? `, changed=${changes.join(",")}` : ""
        }]`,
      });
    } catch {
      /* audit must never break the response */
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    /* Roll back before reporting: the 500 below is only truthful when the
       profile columns and the session revoke did not move. */
    try {
      await conn.rollback();
    } catch {
      /* The transaction may already be closed - the original error matters. */
    }
    console.error("[PROFILE - UPDATE]", err);
    return NextResponse.json({ error: "server_error" }, { status: 500 });
  } finally {
    conn.release();
  }
}
