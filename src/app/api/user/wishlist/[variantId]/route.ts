import type { ResultSetHeader } from "mysql2/promise";
import { NextRequest, NextResponse } from "next/server";

import { getPool } from "../../../../../lib/Database/main.db";
import { apiError } from "../../../../../utils/Api/apiResponse.util";
import { requireAuth } from "../../../../../utils/Auth/Auth.requireRole.util";
import { loadWishlist } from "../../../../../utils/Wishlist/wishlist.util";
import { invalidateVariantCache } from "../../../../../utils/Product/productCache.util";

type VariantRouteContext = {
  params: Promise<{ variantId: string }>;
};

/* -------------------------------------------------------------------------- */
/*  DELETE /api/user/wishlist/[variantId]                                     */
/* -------------------------------------------------------------------------- */

/**
 * Removes one saved version from the shopper's wishlist.
 *
 * @async
 * @function DELETE
 * @description Deletes the `(user_id, variant_id)` row. A delete that matched nothing is a
 *              deliberate `404 NOT_SAVED`, not a silent success: another tab or device
 *              already removed it, and the client settles its optimistic state from the code
 *              instead of rolling back into a lie. The whole wishlist comes back so the page
 *              never needs a refetch. After the row is removed the variant's cached public
 *              product page in Redis is invalidated (best effort). Never cached (`no-store`).
 *
 * @param {NextRequest} _req - Unused; the version is in the path
 * @param {Object} context - Next.js route context
 * @param {Promise<{ variantId: string }>} context.params - `product_variants.id` from the path
 *                                                  (`(await context.params).variantId`)
 *
 * @returns {Promise<NextResponse>} JSON response with the whole wishlist after the
 *              removal:
 *   - ok: always `true`
 *   - items: every remaining saved version, newest first
 *   - summary: `itemCount`, `availableCount`, `unavailableCount` after the removal
 *   - variantIds: the remaining saved ids
 *
 * @throws {400} "That version reference is not valid" - shorter than 2 or longer than 40 chars
 * @throws {401} Unauthorized - No session, inactive account, or a session without a user id
 * @throws {404} `NOT_SAVED` - this version is not in the wishlist
 * @throws {500} "Could not remove this piece" - Database failure
 *
 * @description Workflow:
 *   1. Authenticate with `requireAuth()` and read the trusted user id
 *   2. Read `variantId` from the path and length-check it (2-40 chars) -> 400
 *   3. Initialize the pool and take a connection
 *   4. `DELETE FROM wishlist_items WHERE user_id = ? AND variant_id = ?`
 *   5. `affectedRows === 0` -> 404 `NOT_SAVED`
 *   6. Invalidate the variant's cached public product page with `invalidateVariantCache`
 *   7. Reload the whole wishlist, return 200 with `no-store`
 *   8. Release the connection in `finally`
 */
export async function DELETE(_req: NextRequest, context: VariantRouteContext) {
  const guard = await requireAuth({
    label: "DELETE /api/user/wishlist/[variantId]",
  });
  if (!guard.ok) return guard.response;

  const userId = guard.session.user.id;
  if (!userId) return apiError(401, "VALIDATION", "Unauthorized");

  const variantId = (await context.params).variantId?.trim() ?? "";
  if (variantId.length < 2 || variantId.length > 40) {
    return apiError(400, "VALIDATION", "That version reference is not valid");
  }

  const pool = await getPool();
  const conn = await pool.getConnection();

  try {
    const [result] = await conn.execute<ResultSetHeader>(
      `DELETE FROM wishlist_items WHERE user_id = ? AND variant_id = ?`,
      [userId, variantId],
    );

    if (result.affectedRows === 0) {
      return apiError(404, "NOT_SAVED", "This piece is not in your wishlist");
    }

    await invalidateVariantCache(variantId);

    const payload = await loadWishlist(conn, userId);
    return NextResponse.json(payload, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    console.error("[WISHLIST - ITEM - DELETE]", err);
    return apiError(500, "INTERNAL", "Could not remove this piece");
  } finally {
    conn.release();
  }
}
