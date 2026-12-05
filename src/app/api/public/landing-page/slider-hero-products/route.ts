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
    console.error("[PUBLIC LANDING COLLECTIONS - GET]", err);
    return NextResponse.json(
      { error: "Could not load the landing products" },
      { status: 500 },
    );
  }
}
