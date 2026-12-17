import { NextRequest, NextResponse } from "next/server";

import { getPool } from "../../../../../../lib/Database/main.db";
import { requireManager } from "../../../../../../utils/Auth/Auth.requireRole.util";
import { resolveProductId } from "../../../../../../utils/Product/ProductStudio/productStudio.lookup.util";
import { planProductDelete } from "../../../../../../utils/Product/ProductStudio/productStudio.deletion.util";

/**
 * Previews what deleting a base product would remove.
 *
 * @async
 * @function GET
 * @description Resolves the readable code or id, loads the same impact the
 *              DELETE route uses, and returns it with the active-order block
 *              flag instead of failing. The dialog shows the consequence of
 *              the action before the manager confirms it.
 *
 * @param {NextRequest} _req - Unused request
 * @param {Object} context - Next.js route context
 * @param {Promise<{ id: string }>} context.params - Product id or code
 *
 * @returns {Promise<NextResponse>} `ok` and `impact`
 *
 * @throws {400} Invalid product reference
 * @throws {401} Unauthorized
 * @throws {403} Forbidden
 * @throws {404} "Product not found"
 * @throws {500} "Could not load the deletion preview"
 *
 * @description Workflow:
 *   1. Initialize server and database connection
 *   2. Require a manager session (`requireManager`) and answer its refusal as-is
 *   3. Read `id` from `context.params` and reject a reference shorter than 2 characters
 *   4. Resolve the product id from the internal id or the readable product code
 *   5. Plan the deletion with `planProductDelete` - variants, photos, cart rows,
 *      wishlist saves, reviews, order history and the active-order block flag
 *   6. Answer 404 when the product or its impact cannot be loaded
 *   7. Return 200 response with `ok` and `impact`
 *   8. Release the connection; a thrown plan is logged and answered 500
 */
export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const guard = await requireManager({
    label: "GET /api/manager/product-studio/[id]/delete-preview",
  });
  if (!guard.ok) return guard.response;

  const { id: productRef } = await params;
  if (!productRef || productRef.length < 2) {
    return NextResponse.json(
      { error: "Invalid product reference" },
      { status: 400 },
    );
  }

  const pool = await getPool();
  const conn = await pool.getConnection();

  try {
    const productId = await resolveProductId(conn, productRef);
    if (!productId) {
      return NextResponse.json({ error: "Product not found" }, { status: 404 });
    }

    const impact = await planProductDelete(conn, productId);
    if (!impact) {
      return NextResponse.json({ error: "Product not found" }, { status: 404 });
    }

    return NextResponse.json({ ok: true, impact });
  } catch (err) {
    console.error("[PRODUCT STUDIO - PRODUCT - DELETE PREVIEW]", err);
    return NextResponse.json(
      { error: "Could not load the deletion preview" },
      { status: 500 },
    );
  } finally {
    conn.release();
  }
}
