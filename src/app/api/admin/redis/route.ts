import { NextResponse } from "next/server";

import { requireSuperAdmin } from "../../../../utils/Auth/Auth.requireRole.util";
import { listRedisCache } from "../../../../lib/Redis/redisAdmin.util";

export const dynamic = "force-dynamic";

/**
 * GET /api/admin/redis
 *
 * Lists every key currently stored in Redis grouped by namespace, with the
 * remaining TTL of each key. Super-admin only; includes both environments,
 * storefront caches and operational keys (rate limits, login failures,
 * heartbeat, GeoIP).
 */
export async function GET() {
  const guard = await requireSuperAdmin({ label: "GET /api/admin/redis" });
  if (!guard.ok) return guard.response;

  try {
    const listing = await listRedisCache();
    return NextResponse.json({ ok: true, ...listing });
  } catch (err) {
    console.error("[ADMIN REDIS - GET]", err);
    return NextResponse.json(
      { error: "Could not load the Redis cache" },
      { status: 500 },
    );
  }
}
