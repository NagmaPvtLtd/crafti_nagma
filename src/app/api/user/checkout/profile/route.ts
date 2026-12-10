import { NextRequest } from "next/server";
import type { RowDataPacket } from "mysql2/promise";

import { getPool } from "../../../../../lib/Database/main.db";
import { auditLog } from "../../../../../services/AuditLog.service";
import type { CheckoutProfileResponse } from "../../../../../types/Order/Order.types";
import { apiError, invalidInput, noStore } from "../../../../../utils/Api/apiResponse.util";
import { isValidIndianMobile } from "../../../../../utils/Auth/Auth.phone.util";
import { requireAuth } from "../../../../../utils/Auth/Auth.requireRole.util";
import { getCurrentDateTime } from "../../../../../utils/ValueFetcher/getDateTime.util";
import {
  missingCheckoutProfileFields,
  type CheckoutProfileField,
} from "../../../../../utils/Profile/profileCheckout.util";
import { checkoutProfileSchema } from "../../../../../utils/zod/checkout/checkoutProfile.zod";

/* -------------------------------------------------------------------------- */
/*  POST /api/user/checkout/profile                                           */
/* -------------------------------------------------------------------------- */

/**
 * Saves the name, phone and delivery address collected at checkout.
 *
 * @async
 * @function POST
 * @description Writes the eight checkout fields to the caller's own `users` row
 *              after `checkoutProfileSchema` accepts them. Only these columns are
 *              touched: `landmark`, `company_name` and `gstin` keep their stored
 *              values, so the order form cannot clear them. `full_name` is derived
 *              from first and last name, the phone is stored as `+91XXXXXXXXXX`,
 *              and `phone_verified` becomes true for a valid Indian mobile and
 *              false when the number is cleared. `profile_completed` is
 *              recalculated from the new values plus the stored landmark, which is
 *              the same rule the profile form uses.
 *
 * @param {NextRequest} req - The incoming HTTP request with a JSON body
 * @body {string} first_name - First name (1-100 chars)
 * @body {string} last_name - Last name (1-100 chars)
 * @body {string} phone - Indian mobile, with or without `+91`; stored as `+91XXXXXXXXXX`
 * @body {string} address_line_1 - Address line 1 (1-255 chars)
 * @body {string} address_line_2 - Address line 2 (1-255 chars)
 * @body {string} city - City (1-100 chars)
 * @body {string} state - State (1-100 chars)
 * @body {string} postal_code - 6-digit Indian pincode, first digit 1-9
 *
 * @returns {Promise<NextResponse>} `no-store` JSON response with:
 *   - ok: always `true`
 *   - missing: checkout fields that are still empty after the save (an empty
 *              array means the cart can become an order)
 *
 * @throws {400} Validation error - Body failed `checkoutProfileSchema`, with `details`
 * @throws {401} Unauthorized - No session, inactive account, or no session id
 * @throws {404} `user_not_found` - The session id no longer exists in `users`
 * @throws {500} Database failure while reading or updating `users`
 *
 * @description Workflow:
 *   1. Authenticate the request with `requireAuth()` and read the trusted user id
 *   2. Parse the JSON body and validate it with `checkoutProfileSchema`
 *   3. Initialize the database pool and take a connection
 *   4. Select the stored `landmark` and the existing phone state for the user
 *   5. Return 404 when the row no longer exists
 *   6. Derive `full_name` from first and last name
 *   7. Derive `phone_verified` from the new phone and the stored flag
 *   8. Recompute `profile_completed` from every mandatory profile field
 *   9. Update the checkout columns on `users` with `getCurrentDateTime()`
 *   10. Compute `missing` with `missingCheckoutProfileFields()` over the saved values
 *   11. Write an UPDATE / USER audit row, swallowing any audit error
 *   12. Return 200 `no-store` response with `{ ok, missing }`
 *   13. Release the connection in `finally`
 */
export async function POST(req: NextRequest) {
  const guard = await requireAuth({ label: "POST /api/user/checkout/profile" });
  if (!guard.ok) return guard.response;

  const userId = guard.session.user.id;
  if (!userId) {
    return apiError(401, "UNAUTHORIZED", "Sign in to save your details");
  }

  const json = await req.json().catch(() => null);
  const parsed = checkoutProfileSchema.safeParse(json);
  if (!parsed.success) {
    return invalidInput(parsed.error.flatten().fieldErrors);
  }

  const data = parsed.data;

  const pool = await getPool();
  const conn = await pool.getConnection();

  try {
    const [rows] = await conn.query<CheckoutProfileRow[]>(
      `SELECT id, landmark, phone, phone_verified
         FROM users
        WHERE id = ?
        LIMIT 1`,
      [userId],
    );

    const dbUser = rows[0];
    if (!dbUser) {
      return apiError(404, "USER_NOT_FOUND", "Your account could not be found");
    }

    const fullName = `${data.first_name} ${data.last_name}`.trim();
    const phoneIsValid = isValidIndianMobile(data.phone);
    const phoneVerified = phoneIsValid
      ? true
      : data.phone === ""
        ? false
        : Boolean(dbUser.phone_verified);

    /* Same rule as the profile form: every mandatory field, landmark included.
       The landmark is read from the row because checkout never asks for it. */
    const profileCompleted = [
      data.first_name,
      data.last_name,
      data.phone,
      data.address_line_1,
      data.address_line_2,
      dbUser.landmark ?? "",
      data.city,
      data.state,
      data.postal_code,
    ].every((value) => value.trim().length > 0);

    await conn.query(
      `UPDATE users
          SET first_name        = ?,
              last_name         = ?,
              full_name         = ?,
              phone             = ?,
              phone_verified    = ?,
              address_line_1    = ?,
              address_line_2    = ?,
              city              = ?,
              state             = ?,
              postal_code       = ?,
              profile_completed = ?,
              updated_at        = ?
        WHERE id = ?`,
      [
        data.first_name,
        data.last_name,
        fullName || null,
        data.phone || null,
        phoneVerified,
        data.address_line_1,
        data.address_line_2,
        data.city,
        data.state,
        data.postal_code,
        profileCompleted,
        getCurrentDateTime(),
        dbUser.id,
      ],
    );

    const missing: CheckoutProfileField[] = missingCheckoutProfileFields(data);

    try {
      await auditLog.log(pool, {
        userId: dbUser.id,
        action: "UPDATE",
        entityType: "USER",
        entityId: dbUser.id,
        description: `Checkout details saved. [id=${dbUser.id}, missing=${missing.join(",") || "none"}]`,
      });
    } catch {
      /* audit must never break the response */
    }

    const payload: CheckoutProfileResponse = { ok: true, missing };
    return noStore(payload);
  } catch (err) {
    console.error("[CHECKOUT - PROFILE]", err);
    return apiError(500, "SERVER_ERROR", "Could not save your details");
  } finally {
    conn.release();
  }
}

/** The subset of `users` this route reads before it writes. */
interface CheckoutProfileRow extends RowDataPacket {
  id: string;
  landmark: string | null;
  phone: string | null;
  phone_verified: number | boolean;
}
