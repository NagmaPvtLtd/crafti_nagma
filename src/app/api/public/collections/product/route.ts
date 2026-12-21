import { NextRequest, NextResponse } from "next/server";

import { loadProductDetail } from "../../../../../utils/Product/productDetail.util";

/* -------------------------------------------------------------------------- */
/*  GET /api/public/collections/product?code=<code>&variant=<sku>             */
/*                                                                            */
/*  Only ONE variant's full data is loaded per request — the one named by     */
/*  `variant` (its SKU, or its id), falling back to the product's default.    */
/*  `variants` ships just the SKU skeleton (id, SKU, status, option values)   */
/*  so the option chips know which SKU to ask for next; changing a value      */
/*  triggers a fresh request for that SKU instead of shipping every variant.  */
/* -------------------------------------------------------------------------- */

/**
 * Fetches one active storefront product with a single active variant in full.
 *
 * @async
 * @function GET
 * @description Public route with no auth check. Resolves the product by `code`,
 *              slug or id and loads one active variant in full, falling back to the
 *              featured/default active variant when `variant` is omitted or inactive;
 *              a product with no active variant returns `variant: null`. `variants`
 *              carries the SKU skeleton so the client can request another SKU when an
 *              option changes. Product and variant loading is delegated to the shared
 *              `loadProductDetail` helper.
 *
 * @param {NextRequest} req - The incoming HTTP request
 *
 * @query {string} code - Product code, slug or id (required, max 120 chars)
 * @query {string} [variant] - Variant SKU or id to load in full (optional, max 120 chars)
 * @query {string} [buyable] - `1` to pick only a version that can be bought now (active,
 *                             stock shown and above zero); `variant` still wins when it
 *                             qualifies
 *
 * @returns {Promise<NextResponse>} JSON response with:
 *   - ok: `true`
 *   - product: `id`, `code`, `name`, `slug`, `briefDescription`, `description`,
 *              `processingTime`, `deliveryCharges`, `isFeatured`, `dimensions`, `images`,
 *              `options`, `reviews` (average, count), `features`, `careInstructions`,
 *              `giftIncluded`, `category`, `subcategory`, `href`, `wishlistCount`
 *   - variant: the one active variant loaded in full with copy, `processingTime`,
 *              `price`, `compareAtPrice`, `deliveryCharges`, `stock`, `minOrderQty`,
 *              `maxOrderQty`, `weight`, `dimensions`, `status`, `isFeatured`, `features`,
 *              `careInstructions`, `images`, `optionValueIds`, `reviews`; or `null` when
 *              the product has no active variant
 *   - variants: SKU skeleton of every sellable variant (`id`, `sku`, `status`,
 *               `optionValueIds`, `available`, `soldOut`)
 *   - On 400, 404 and 500 responses the body is `{ error: string }`
 *
 * @throws {400} Missing `code`, a `code` longer than 120 chars, or a `variant` longer
 *               than 120 chars
 * @throws {404} "Product not found" - No active product matches the supplied `code`,
 *               slug or id
 * @throws {500} "Could not load this product" - Database failure
 *
 * @description Workflow:
 *   1. Read and trim `code` and `variant` from `req.nextUrl.searchParams`
 *   2. Reject a missing or over-120-character `code` with 400
 *      `"A product code is required"`
 *   3. Reject an over-120-character `variant` with 400
 *      `"That variant reference is not valid"`
 *   4. Call the shared `loadProductDetail` helper with `code`, `variant` and
 *      `buyable === "1"`
 *   5. Return 404 `"Product not found"` when no active product matches the reference
 *   6. Return 200 JSON with the loaded product, selected variant and variant skeleton
 *   7. Log and return 500 `"Could not load this product"` when the loader throws
 */
export async function GET(req: NextRequest) {
  const { searchParams } = req.nextUrl;
  const ref = (searchParams.get("code") ?? "").trim();
  const variantRef = (searchParams.get("variant") ?? "").trim();

  if (!ref || ref.length > 120) {
    return NextResponse.json(
      { error: "A product code is required" },
      { status: 400 },
    );
  }

  if (variantRef.length > 120) {
    return NextResponse.json(
      { error: "That variant reference is not valid" },
      { status: 400 },
    );
  }

  try {
    const loaded = await loadProductDetail(
      ref,
      variantRef,
      searchParams.get("buyable") === "1",
    );

    if (!loaded) {
      return NextResponse.json({ error: "Product not found" }, { status: 404 });
    }

    return NextResponse.json(loaded.response);
  } catch (err) {
    console.error("[PUBLIC - COLLECTIONS - PRODUCT - GET]", err);
    return NextResponse.json(
      { error: "Could not load this product" },
      { status: 500 },
    );
  }
}
