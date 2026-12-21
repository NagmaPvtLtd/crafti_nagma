import { NextResponse } from "next/server";

import GlobalValues from "../../../../../services/GlobalValues.service";
import { RedisKeyService } from "../../../../../services/RedisKey.service";
import {
  readCachedJson,
  writeCachedJson,
} from "../../../../../lib/Redis/redisCache.util";

const LOG_LABEL = "PUBLIC PROMO ANNOUNCEMENT BAR";

/* The text is edited in the manager, which deletes the cached response
   (`invalidateLandingCache`), so edits show immediately. The route is never
   prerendered or browser-cached. */
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Public text for the scrolling strip at the top of the website.
 *
 * @async
 * @function GET
 * @description Public route with no auth check. The text is the
 *              `PROMO_ANNOUNCEMENT_BAR` value from `global_values`, read by
 *              `GlobalValues.getPromoAnnouncementBar()`. The stored text is
 *              trimmed and returned as plain text — never HTML.
 *
 *              `text` is an empty string in every case that should hide the
 *              strip: the row is missing, the row is inactive, or a manager
 *              saved an empty value. The client only renders the strip when
 *              `text` is not empty. The response is cached in Redis for one
 *              minute; a Redis failure falls back to the database.
 *
 * @returns {Promise<NextResponse>} JSON response with:
 *   - ok: `true`
 *   - text: the announcement, or `""` when the strip must stay hidden
 *
 * @throws {500} "Could not load the promo announcement bar" - database failure
 *
 * @description Workflow:
 *   1. Read the cached payload from Redis with `RedisKeyService.landingPromoAnnouncementBar()`
 *   2. Return 200 `no-store` with the cached payload when present
 *   3. Read the `PROMO_ANNOUNCEMENT_BAR` value through the global values service
 *   4. Write the payload to Redis and return 200 with `ok` and the trimmed `text`, `Cache-Control: no-store`
 *   5. Answer 500 "Could not load the promo announcement bar" when the read throws
 */
interface PromoAnnouncementBarPayload {
  ok: true;
  text: string;
}

export async function GET() {
  try {
    const { redis_key, redis_ttl } =
      RedisKeyService.landingPromoAnnouncementBar();
    const cached = await readCachedJson<PromoAnnouncementBarPayload>(
      redis_key,
      LOG_LABEL,
    );

    if (cached) {
      return NextResponse.json(cached, {
        headers: { "Cache-Control": "no-store" },
      });
    }

    const text = await GlobalValues.getPromoAnnouncementBar();
    const payload: PromoAnnouncementBarPayload = { ok: true, text };

    await writeCachedJson(redis_key, redis_ttl, payload, LOG_LABEL);

    return NextResponse.json(payload, {
      headers: {
        /* The browser still checks the server; Redis owns the server cache. */
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    console.error("[PUBLIC PROMO ANNOUNCEMENT BAR]", err);
    return NextResponse.json(
      { error: "Could not load the promo announcement bar" },
      { status: 500 },
    );
  }
}
