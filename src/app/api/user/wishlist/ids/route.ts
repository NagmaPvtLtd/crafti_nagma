import { NextResponse } from "next/server";

import { getPool } from "../../../../../lib/Database/main.db";
import type { WishlistIdsResponse } from "../../../../../types/Wishlist.types";
import { apiError } from "../../../../../utils/Api/apiResponse.util";
import { requireAuth } from "../../../../../utils/Auth/Auth.requireRole.util";
import { wishlistVariantIds } from "../../../../../utils/Wishlist/wishlist.util";

/* -------------------------------------------------------------------------- */
/*  GET /api/user/wishlist/ids                                                */
/* -------------------------------------------------------------------------- */

/**
 * Returns just the ids of the saved versions.
 *
 * @async
 * @function GET
 * @description The cheapest call the product heart can make: it needs "is this version
 *              saved", not the cards. One indexed read on `idx_wishlist_user_created`,
 *              ordered newest first and bounded by the 25-row cap. A guest gets `401`,
 *              which the client caches as its `guest` state - a guest having no wishlist is
 *              a fact, not an error. Never cached (`no-store`).
 *
 * @returns {Promise<NextResponse>} JSON response with:
 *   - ok: always `true`
 *   - variantIds: the saved variant ids, newest first (at most 25)
 *
 * @throws {401} Unauthorized - No session, inactive account, or a session without a user id
 * @throws {500} "Could not load your wishlist" - Database failure
 *
 * @description Workflow:
 *   1. Authenticate with `requireAuth()` and read the trusted user id
 *   2. Initialize the database pool with `getPool()` and take a connection
 *   3. Select `variant_id` from `wishlist_items` for this user, `created_at DESC, id DESC`
 *   4. Return 200 with `{ ok, variantIds }` and `Cache-Control: no-store`
 *   5. Release the connection in `finally`
 */
export async function GET() {
  const guard = await requireAuth({ label: "GET /api/user/wishlist/ids" });
  if (!guard.ok) return guard.response;

  const userId = guard.session.user.id;
  if (!userId) return apiError(401, "VALIDATION", "Unauthorized");

  const pool = await getPool();
  const conn = await pool.getConnection();

  try {
    const variantIds = await wishlistVariantIds(conn, userId);
    const payload: WishlistIdsResponse = { ok: true, variantIds };
    return NextResponse.json(payload, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    console.error("[WISHLIST - IDS - GET]", err);
    return apiError(500, "VALIDATION", "Could not load your wishlist");
  } finally {
    conn.release();
  }
}
