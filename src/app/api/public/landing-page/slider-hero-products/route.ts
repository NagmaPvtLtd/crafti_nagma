import { NextResponse } from "next/server";

import { getLandingProducts } from "../../../../../utils/Product/landingProducts.util";
import type { LandingCollectionsResponse } from "../../../../../types/Collection.types";

/* The strip changes as products are featured or random picks rotate, and a
   fresh order can move the count; never serve a build-time snapshot. */
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Public, strip-sized product list for the landing page.
 *
 * @async
 * @function GET
 * @description Returns at most 20 cards: every featured product first, then a
 *              random draw of non-featured products. The payload is only what
 *              a landing card renders, unlike `/api/public/collections` which
 *              powers the whole catalogue page.
 *
 * @returns {Promise<NextResponse>} `{ ok: true, products: LandingProduct[] }`
 *
 * @throws {500} "Could not load the landing products" - database failure
 *
 * @description Workflow:
 *   1. Initialize server and database connection
 *   2. Call `getLandingProducts()` - active sellable products with featured picks first,
 *      then a random draw of the rest, capped at `LANDING_STRIP_SLOTS`
 *   3. Wrap the cards as `{ ok: true, products }`
 *   4. Return 200 response with `Cache-Control: no-store`
 *   5. Answer 500 "Could not load the landing products" when the read throws
 */
export async function GET() {
  try {
    const products = await getLandingProducts();
    const payload: LandingCollectionsResponse = { ok: true, products };

    return NextResponse.json(payload, {
      headers: {
        /* A just-featured product should appear on the next landing load. */
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    console.error("[PUBLIC LANDING PRODUCTS - GET]", err);
    return NextResponse.json(
      { error: "Could not load the landing products" },
      { status: 500 },
    );
  }
}
