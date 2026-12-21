import type { RowDataPacket } from "mysql2/promise";
import { NextRequest, NextResponse } from "next/server";

import { getPool } from "../../../../lib/Database/main.db";
import {
  apiError,
  invalidInput,
  isDuplicateEntry,
} from "../../../../utils/Api/apiResponse.util";
import { requireAuth } from "../../../../utils/Auth/Auth.requireRole.util";
import { getCurrentDateTime } from "../../../../utils/ValueFetcher/getDateTime.util";
import {
  MAX_WISHLIST_ITEMS,
  WISHLIST_FULL_MESSAGE,
} from "../../../../utils/Wishlist/wishlistLimit.util";
import { loadWishlist } from "../../../../utils/Wishlist/wishlist.util";
import { generateULID } from "../../../../utils/generateULID.util";
import { wishlistAddSchema } from "../../../../utils/zod/wishlist/wishlist.zod";
import { invalidateVariantCache } from "../../../../utils/Product/productCache.util";

interface VariantGuardRow extends RowDataPacket {
  id: string;
  variant_status: "active" | "inactive";
  product_status: "active" | "inactive";
}

interface WishlistIdRow extends RowDataPacket {
  id: string;
}

interface WishlistCountRow extends RowDataPacket {
  total: number | string;
}

const NO_STORE = { "Cache-Control": "no-store" } as const;

/* -------------------------------------------------------------------------- */
/*  GET /api/user/wishlist                                                    */
/* -------------------------------------------------------------------------- */

/**
 * Returns the signed-in shopper's whole wishlist, newest first.
 *
 * @async
 * @function GET
 * @description Reads every saved version with its product and variant state and derives
 *              availability at read time, so a piece that was switched off, sold out or had
 *              its stock hidden is reported with a reason instead of vanishing. User data is
 *              never cached (`no-store`). The response carries the cards, their summary and
 *              the plain id set, so the page and the product heart agree from one call.
 *
 * @returns {Promise<NextResponse>} JSON response with:
 *   - ok: always `true`
 *   - items: one entry per saved version, newest first (`variantId`, `productId`,
 *            `productCode`, `productName`, `productSlug`, `variantName`, `optionLabel`,
 *            `sku`, `imageUrl`, `price`, `compareAtPrice`, `stock`, `href`, `availability`,
 *            `unavailableReason`, `addedAt`)
 *   - summary: `itemCount`, `availableCount`, `unavailableCount`
 *   - variantIds: the saved variant ids, in the same order
 *
 * @throws {401} Unauthorized - No session, inactive account, or a session without a user id
 * @throws {500} "Could not load your wishlist" - Database failure
 *
 * @description Workflow:
 *   1. Authenticate with `requireAuth()` and read the trusted user id
 *   2. Initialize the database pool with `getPool()` and take a connection
 *   3. Load the saved rows joined to `product_variants` and `products`, newest first
 *   4. Load one image per variant (`product_variant`, falling back to `product`)
 *   5. Load the option labels (`Red / M`) and each row's category/subcategory for `href`
 *   6. Derive `availability` + `unavailableReason` with `wishlistAvailability()` and build
 *      `summary` and `variantIds`
 *   7. Return 200 with the payload and `Cache-Control: no-store`
 *   8. Release the connection in `finally`
 */
export async function GET() {
  const guard = await requireAuth({ label: "GET /api/user/wishlist" });
  if (!guard.ok) return guard.response;

  const userId = guard.session.user.id;
  if (!userId) return apiError(401, "VALIDATION", "Unauthorized");

  const pool = await getPool();
  const conn = await pool.getConnection();

  try {
    const payload = await loadWishlist(conn, userId);
    return NextResponse.json(payload, { headers: NO_STORE });
  } catch (err) {
    console.error("[WISHLIST - GET]", err);
    return apiError(500, "INTERNAL", "Could not load your wishlist");
  } finally {
    conn.release();
  }
}

/* -------------------------------------------------------------------------- */
/*  POST /api/user/wishlist                                                   */
/* -------------------------------------------------------------------------- */

/**
 * Saves one version to the shopper's wishlist.
 *
 * @async
 * @function POST
 * @description Login-first write; there is no guest list. The version and its product must
 *              both be `active` - out of stock is allowed, because that is what a wishlist
 *              is for. Saving something already saved answers `409 ALREADY_SAVED` instead of
 *              succeeding silently: a stale tab learns the truth from the code and corrects
 *              itself without rolling back. A `FOR UPDATE` lock on the shopper's own row
 *              serialises parallel saves, so two requests cannot both pass the cap. The cap
 *              is checked after the duplicate check, so a re-save never reports "full". After
 *              the commit the variant's cached public product page in Redis is invalidated
 *              (best effort).
 *
 * @param {NextRequest} req - The incoming HTTP request with a JSON body
 *
 * @body {string} variantId - `product_variants.id` to save (trimmed, 2-40 characters)
 *
 * @returns {Promise<NextResponse>} JSON response with the whole wishlist after the
 *              write:
 *   - ok: always `true`
 *   - items: every saved version, newest first (shaped like `GET /api/user/wishlist`)
 *   - summary: `itemCount`, `availableCount`, `unavailableCount`
 *   - variantIds: the saved variant ids
 *
 * @throws {400} Validation failed - malformed body, or a `variantId` outside 2-40 chars
 * @throws {400} `WISHLIST_FULL` - the shopper already holds 25 versions
 *               ("Your wishlist holds 25 pieces - remove one to save another")
 * @throws {401} Unauthorized - No session, inactive account, or a session without a user id
 * @throws {404} `VARIANT_NOT_FOUND` - no version with that id exists
 * @throws {404} `PRODUCT_UNAVAILABLE` - the version or its product is switched off
 * @throws {409} `ALREADY_SAVED` - this version is already in the wishlist
 * @throws {500} "Could not save this piece" - Database failure
 *
 * @description Workflow:
 *   1. Authenticate with `requireAuth()` and read the trusted user id
 *   2. Parse the JSON body and validate it with `wishlistAddSchema` (400 on failure)
 *   3. Initialize the pool, take a connection and begin a transaction
 *   4. Select the variant with its product status; missing or inactive -> 404
 *      `PRODUCT_UNAVAILABLE`
 *   5. Lock the shopper's own `users` row `FOR UPDATE`, so parallel saves queue here
 *   6. Select the existing `wishlist_items` row; present -> 409 `ALREADY_SAVED`
 *   7. `COUNT(*)` the shopper's rows; 25 or more -> 400 `WISHLIST_FULL`
 *   8. Insert the row with `generateULID("wsh")`; a lost duplicate race (`ER_DUP_ENTRY`)
 *      becomes the same 409
 *   9. Commit and invalidate the variant's cached public product page with
 *      `invalidateVariantCache`
 *  10. Reload the whole wishlist and return 200 with `no-store`
 *  11. Release the connection in `finally`
 */
export async function POST(req: NextRequest) {
  const guard = await requireAuth({ label: "POST /api/user/wishlist" });
  if (!guard.ok) return guard.response;

  const userId = guard.session.user.id;
  if (!userId) return apiError(401, "VALIDATION", "Unauthorized");

  const body = await req.json().catch(() => null);
  const parsed = wishlistAddSchema.safeParse(body);
  if (!parsed.success) {
    return invalidInput(parsed.error.flatten().fieldErrors);
  }

  const { variantId } = parsed.data;
  const pool = await getPool();
  const conn = await pool.getConnection();

  try {
    await conn.beginTransaction();

    const [variantRows] = await conn.query<VariantGuardRow[]>(
      `SELECT v.id, v.status AS variant_status, p.status AS product_status
         FROM product_variants v
         JOIN products p ON p.id = v.product_id
        WHERE v.id = ?
        LIMIT 1`,
      [variantId],
    );

    const variant = variantRows[0];
    if (!variant) {
      await conn.rollback();
      return apiError(
        404,
        "VARIANT_NOT_FOUND",
        "That version could not be found",
      );
    }

    if (
      variant.product_status !== "active" ||
      variant.variant_status !== "active"
    ) {
      await conn.rollback();
      return apiError(
        404,
        "PRODUCT_UNAVAILABLE",
        "This version is no longer available",
      );
    }

    /* Serialise this shopper's saves: a row lock on their own account makes two
       parallel requests queue, so both cannot pass the duplicate and cap checks. */
    await conn.query(`SELECT id FROM users WHERE id = ? FOR UPDATE`, [userId]);

    const [existing] = await conn.query<WishlistIdRow[]>(
      `SELECT id
         FROM wishlist_items
        WHERE user_id = ? AND variant_id = ?
        LIMIT 1`,
      [userId, variantId],
    );

    if (existing[0]) {
      await conn.rollback();
      return apiError(
        409,
        "ALREADY_SAVED",
        "This version is already in your wishlist",
      );
    }

    const [countRows] = await conn.query<WishlistCountRow[]>(
      `SELECT COUNT(*) AS total FROM wishlist_items WHERE user_id = ?`,
      [userId],
    );
    const total = Number(countRows[0]?.total ?? 0);

    if (total >= MAX_WISHLIST_ITEMS) {
      await conn.rollback();
      return apiError(400, "WISHLIST_FULL", WISHLIST_FULL_MESSAGE);
    }

    const now = getCurrentDateTime();

    try {
      await conn.execute(
        `INSERT INTO wishlist_items
                (id, user_id, variant_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?)`,
        [generateULID("wsh"), userId, variantId, now, now],
      );
    } catch (err) {
      if (isDuplicateEntry(err)) {
        await conn.rollback();
        return apiError(
          409,
          "ALREADY_SAVED",
          "This version is already in your wishlist",
        );
      }
      throw err;
    }

    await conn.commit();

    await invalidateVariantCache(variantId);

    const payload = await loadWishlist(conn, userId);
    return NextResponse.json(payload, { headers: NO_STORE });
  } catch (err) {
    try {
      await conn.rollback();
    } catch {
      /* The transaction may already be closed - the original error matters. */
    }
    console.error("[WISHLIST - POST]", err);
    return apiError(500, "INTERNAL", "Could not save this piece");
  } finally {
    conn.release();
  }
}

/* -------------------------------------------------------------------------- */
/*  DELETE /api/user/wishlist                                                 */
/* -------------------------------------------------------------------------- */

/**
 * Empties the shopper's wishlist.
 *
 * @async
 * @function DELETE
 * @description Deletes every saved version for the signed-in shopper in one statement.
 *              Idempotent: an already-empty wishlist answers `200` with the empty payload,
 *              because the client's intent ("nothing saved") is already true. Before deleting,
 *              the saved variant ids are read and every one of their cached public product
 *              pages in Redis is invalidated (best effort).
 *
 * @returns {Promise<NextResponse>} JSON response with the empty wishlist:
 *   - ok: always `true`
 *   - items: `[]`
 *   - summary: `itemCount`, `availableCount`, `unavailableCount` all `0`
 *   - variantIds: `[]`
 *
 * @throws {401} Unauthorized - No session, inactive account, or a session without a user id
 * @throws {500} "Could not clear your wishlist" - Database failure
 *
 * @description Workflow:
 *   1. Authenticate with `requireAuth()` and read the trusted user id
 *   2. Initialize the pool and take a connection
 *   3. Select the shopper's saved `variant_id` values from `wishlist_items`
 *   4. `DELETE FROM wishlist_items WHERE user_id = ?`
 *   5. Invalidate every removed variant's cached public product page with
 *      `invalidateVariantCache`
 *   6. Reload the (now empty) wishlist and return 200 with `no-store`
 *   7. Release the connection in `finally`
 */
export async function DELETE() {
  const guard = await requireAuth({ label: "DELETE /api/user/wishlist" });
  if (!guard.ok) return guard.response;

  const userId = guard.session.user.id;
  if (!userId) return apiError(401, "VALIDATION", "Unauthorized");

  const pool = await getPool();
  const conn = await pool.getConnection();

  try {
    const [savedRows] = await conn.query<VariantGuardRow[]>(
      `SELECT variant_id AS id FROM wishlist_items WHERE user_id = ?`,
      [userId],
    );
    await conn.execute(`DELETE FROM wishlist_items WHERE user_id = ?`, [
      userId,
    ]);
    await invalidateVariantCache(savedRows.map((row) => row.id));
    const payload = await loadWishlist(conn, userId);
    return NextResponse.json(payload, { headers: NO_STORE });
  } catch (err) {
    console.error("[WISHLIST - DELETE]", err);
    return apiError(500, "VALIDATION", "Could not clear your wishlist");
  } finally {
    conn.release();
  }
}
