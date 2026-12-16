import { NextRequest, NextResponse } from "next/server";
import type { RowDataPacket } from "mysql2";

import { invalidInput } from "../../../../../../utils/Api/apiResponse.util";
import { getPool } from "../../../../../../lib/Database/main.db";
import { requireManager } from "../../../../../../utils/Auth/Auth.requireRole.util";
import { resolveProductId } from "../../../../../../utils/Product/ProductStudio/productStudio.lookup.util";
import { planOptionRemoval } from "../../../../../../utils/Product/ProductStudio/productStudio.deletion.util";
import { productOptionImpactSchema } from "../../../../../../utils/zod/product/manager.productDeletion.zod";

interface OptionIdRow extends RowDataPacket {
  id: string;
  global_option_id: string;
}

interface OptionValueIdRow extends RowDataPacket {
  id: string;
  global_option_value_id: string;
  global_option_id: string;
}

/**
 * Previews the variants that an option edit would delete.
 *
 * @async
 * @function POST
 * @description Accepts the same option selection the edit form is about to
 *              save. Only removals retire rows: every variant that links a
 *              removed option or value is returned with `delete`, plus any
 *              sibling that would lose its borrowed photos. The impact is
 *              `blocked` while any of those variants sits in a live order.
 *              Added options and values retire nothing — those variants become
 *              outdated and are replaced by "Regenerate variants" instead.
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
 *
 * @description Workflow:
 *   1. Initialize server and database connection
 *   2. Require a manager session (`requireManager`) and answer its refusal as-is
 *   3. Reject a product reference shorter than 2 characters
 *   4. Parse `{ options }` with `productOptionImpactSchema` and answer 400 `Validation failed`
 *   5. Resolve the product id from the internal id or the readable code, else 404
 *   6. Read the stored `product_options` and `product_option_values` rows
 *   7. Diff the request against them: an option id or value id that is missing is a removal
 *   8. Call `planOptionRemoval` with the removed ids to load the affected variants, their
 *      photos, cart and wishlist rows and the siblings that lose borrowed photos
 *   9. Return 200 response with `ok` and `impact` (`blocked` while a variant sits in a live order)
 *   10. Release the connection; a thrown plan is logged and answered 500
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

    /* Compare the request with what the product stores today: anything that
       disappears is a removal and takes its variants with it. */
    const requested = new Map(
      parsed.data.options.map((option) => [
        option.optionId,
        new Set(option.valueIds),
      ]),
    );
    const [optionRows] = await conn.query<OptionIdRow[]>(
      `SELECT id, global_option_id FROM product_options WHERE product_id = ?`,
      [productId],
    );
    const [valueRows] = await conn.query<OptionValueIdRow[]>(
      `SELECT pov.id, pov.global_option_value_id, po.global_option_id
         FROM product_option_values pov
         JOIN product_options po ON po.id = pov.option_id
        WHERE po.product_id = ?`,
      [productId],
    );

    const impact = await planOptionRemoval(conn, productId, {
      optionIds: optionRows
        .filter((row) => !requested.has(row.global_option_id))
        .map((row) => row.id),
      valueIds: valueRows
        .filter(
          (row) =>
            !requested
              .get(row.global_option_id)
              ?.has(row.global_option_value_id),
        )
        .map((row) => row.id),
    });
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
