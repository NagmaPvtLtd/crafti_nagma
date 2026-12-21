import { NextResponse } from "next/server";

import { getLandingProducts } from "../../../../../utils/Product/landingProducts.util";
import { RedisKeyService } from "../../../../../services/RedisKey.service";
import {
  readCachedJson,
  writeCachedJson,
} from "../../../../../lib/Redis/redisCache.util";
import type { LandingCollectionsResponse } from "../../../../../types/Collection.types";

const LOG_LABEL = "PUBLIC LANDING PRODUCTS - GET";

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
 *              powers the whole catalogue page. The response is cached in
 *              Redis for 24 hours; product-studio writes delete the key
 *              (`invalidateLandingCache`), and a Redis failure falls back to
 *              the database.
 *
 * @returns {Promise<NextResponse>} `{ ok: true, products: LandingProduct[] }`
 *
 * @throws {500} "Could not load the landing products" - database failure
 *
 * @description Workflow:
 *   1. Read the cached payload from Redis with `RedisKeyService.landingSliderHeroProducts()`
 *   2. Return 200 `no-store` with the cached payload when present
 *   3. Initialize server and database connection
 *   4. Call `getLandingProducts()` - active sellable products with featured picks first,
 *      then a random draw of the rest, capped at `LANDING_STRIP_SLOTS`
 *   5. Wrap the cards as `{ ok: true, products }`, write the payload to Redis
 *   6. Return 200 response with `Cache-Control: no-store`
 *   7. Answer 500 "Could not load the landing products" when the read throws
 */
export async function GET() {
  try {
    const { redis_key, redis_ttl } = RedisKeyService.landingSliderHeroProducts();
    const cached = await readCachedJson<LandingCollectionsResponse>(
      redis_key,
      LOG_LABEL,
    );

    if (cached) {
      return NextResponse.json(cached, {
        headers: { "Cache-Control": "no-store" },
      });
    }

    const products = await getLandingProducts();
    const payload: LandingCollectionsResponse = { ok: true, products };

    await writeCachedJson(redis_key, redis_ttl, payload, LOG_LABEL);

    return NextResponse.json(payload, {
      headers: {
        /* The browser still checks the server; Redis owns the server cache. */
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
