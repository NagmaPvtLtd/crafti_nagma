import { NextRequest, NextResponse } from "next/server";

import { invalidInput } from "../../../../../../utils/Api/apiResponse.util";
import { getPool } from "../../../../../../lib/Database/main.db";
import { requireManager } from "../../../../../../utils/Auth/Auth.requireRole.util";
import { resolveProductId } from "../../../../../../utils/ProductStudio/productStudio.lookup.util";
import { planOptionChange } from "../../../../../../utils/ProductStudio/productStudio.deletion.util";
import { productOptionImpactSchema } from "../../../../../../utils/zod/product/manager.productDeletion.zod";

/**
 * Previews the variants that an option edit would retire.
 *
 * @async
 * @function POST
 * @description Accepts the same option selection the edit form is about to
 *              save. Every variant whose combination no longer matches the
 *              selected values is returned with `delete` (no active order) or
 *              `disable` (still has an active order), plus any sibling that
 *              would lose its borrowed photos.
 *
 * @param {NextRequest} req - Request with `{ options }`
 * @param {Object} context - Next.js route context
 * @param {Promise<{ id: string }>} context.params - Product id or code
 *
 * @returns {Promise<NextResponse>} `ok` and `impact`
 *
 * @throws {400} Validation failed
 * @throws {401} Unauthorized
 * @throws {403} Forbidden
 * @throws {404} "Product not found"
 * @throws {500} "Could not preview the option change"
 */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const guard = await requireManager({
    label: "POST /api/manager/product-studio/[id]/option-impact",
  });
  if (!guard.ok) return guard.response;

  const { id: productRef } = await params;
  if (!productRef || productRef.length < 2) {
    return NextResponse.json(
      { error: "Invalid product reference" },
      { status: 400 },
    );
  }

  const json = await req.json().catch(() => null);
  const parsed = productOptionImpactSchema.safeParse(json);
  if (!parsed.success) {
    return invalidInput(parsed.error.flatten().fieldErrors);
  }

  const pool = await getPool();
  const conn = await pool.getConnection();

  try {
    const productId = await resolveProductId(conn, productRef);
    if (!productId) {
      return NextResponse.json({ error: "Product not found" }, { status: 404 });
    }

    const impact = await planOptionChange(conn, productId, parsed.data.options);
    if (!impact) {
      return NextResponse.json({ error: "Product not found" }, { status: 404 });
    }

    return NextResponse.json({ ok: true, impact });
  } catch (err) {
    console.error("[PRODUCT STUDIO - PRODUCT - OPTION IMPACT]", err);
    return NextResponse.json(
      { error: "Could not preview the option change" },
      { status: 500 },
    );
  } finally {
    conn.release();
  }
}
