import { NextRequest, NextResponse } from "next/server";

import { getPool } from "../../../../../lib/Database/main.db";
import { requireRole } from "../../../../../utils/Auth/Auth.requireRole.util";
import { getCurrentDateTime } from "../../../../../utils/ValueFetcher/getDateTime.util";
import { upiIdSchema } from "../../../../../utils/zod/auth.profile.zod";

/**
 * Saves only the signed-in shopper's refund UPI ID.
 *
 * @async
 * @function POST
 * @description Used by the cancellation request gate on the orders page. The
 *              full profile update needs every required profile field, while a
 *              shopper can request cancellation after placing an order with
 *              only the checkout fields filled.
 *
 * @param {NextRequest} req - The incoming HTTP request with `{ upi_id }`
 * @returns {Promise<NextResponse>} `{ ok: true, upi_id }`
 * @throws {400} Validation failed - UPI ID is empty or not valid
 * @throws {401} Unauthorized - No session or no session user id
 * @throws {500} `server_error` - Database failure while saving
 */
export async function POST(req: NextRequest) {
  const guard = await requireRole(["customer"], {
    label: "POST /api/auth/profile/update-upi",
  });
  if (!guard.ok) return guard.response;

  const userId = guard.session.user.id;
  if (!userId) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const body = await req.json().catch(() => null);
  const parsed = upiIdSchema.safeParse(
    (body as { upi_id?: unknown } | null)?.upi_id ?? "",
  );

  if (!parsed.success || parsed.data.length === 0) {
    return NextResponse.json(
      {
        error: "invalid_input",
        details: {
          upi_id: [
            parsed.success
              ? "UPI ID is required"
              : (parsed.error.issues[0]?.message ?? "Enter a valid UPI ID"),
          ],
        },
      },
      { status: 400 },
    );
  }

  try {
    const pool = await getPool();
    await pool.query(
      `UPDATE users
          SET upi_id = ?, updated_at = ?
        WHERE id = ?`,
      [parsed.data, getCurrentDateTime(), userId],
    );

    return NextResponse.json({ ok: true, upi_id: parsed.data });
  } catch (err) {
    console.error("[PROFILE UPI - POST]", err);
    return NextResponse.json({ error: "server_error" }, { status: 500 });
  }
}
