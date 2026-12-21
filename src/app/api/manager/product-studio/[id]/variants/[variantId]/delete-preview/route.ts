import { NextRequest, NextResponse } from "next/server";

import { getPool } from "../../../../../../../../lib/Database/main.db";
import { requireManager } from "../../../../../../../../utils/Auth/Auth.requireRole.util";
import {
  resolveProductId,
  resolveVariantId,
} from "../../../../../../../../utils/Product/ProductStudio/productStudio.lookup.util";
import { planVariantDelete } from "../../../../../../../../utils/Product/ProductStudio/productStudio.deletion.util";

/**
 * Previews what deleting one variant would remove.
 *
 * @async
 * @function GET
 * @description Returns the same impact the DELETE route checks, including the
 *              active-order block, the photos that would be deleted, the cart
 *              and wishlist rows that would be dropped, and any sibling that
 *              would be auto-disabled because it borrowed the photos.
 *
 * @param {NextRequest} _req - Unused request
 * @param {Object} context - Next.js route context
 * @param {Promise<{ id: string, variantId: string }>} context.params - Product
 *        and variant id or readable references
 *
 * @returns {Promise<NextResponse>} `ok` and `impact`
 *
 * @throws {400} Invalid product or variant reference
 * @throws {401} Unauthorized
 * @throws {403} Forbidden
 * @throws {404} "Product not found" or "Variant not found"
 * @throws {500} "Could not load the deletion preview"
 *
 * @description Workflow:
 *   1. Initialize server and database connection
 *   2. Require a manager session (`requireManager`) and answer its refusal as-is
 *   3. Reject a product or variant reference shorter than 2 characters
 *   4. Resolve the product id, then the variant id scoped to that product, answering 404
 *      for each miss
 *   5. Call `planVariantDelete` for the active-order block, the photos that would be
 *      deleted, the cart and wishlist rows and the siblings left photo-less
 *   6. Return 200 response with `ok` and `impact`
 *   7. Release the connection; a thrown plan is logged and answered 500
 */
export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string; variantId: string }> },
) {
  const guard = await requireManager({
    label:
      "GET /api/manager/product-studio/[id]/variants/[variantId]/delete-preview",
  });
  if (!guard.ok) return guard.response;

  const { id: productRef, variantId: variantRef } = await params;
  if (!productRef || productRef.length < 2) {
    return NextResponse.json(
      { error: "Invalid product reference" },
      { status: 400 },
    );
  }
  if (!variantRef || variantRef.length < 2) {
    return NextResponse.json(
      { error: "Invalid variant reference" },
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
    const variantId = await resolveVariantId(conn, productId, variantRef);
    if (!variantId) {
      return NextResponse.json({ error: "Variant not found" }, { status: 404 });
    }

    const impact = await planVariantDelete(conn, productId, variantId);
    if (!impact) {
      return NextResponse.json({ error: "Variant not found" }, { status: 404 });
    }

    return NextResponse.json({ ok: true, impact });
  } catch (err) {
    console.error("[PRODUCT STUDIO - VARIANT - DELETE PREVIEW]", err);
    return NextResponse.json(
      { error: "Could not load the deletion preview" },
      { status: 500 },
    );
  } finally {
    conn.release();
  }
}
