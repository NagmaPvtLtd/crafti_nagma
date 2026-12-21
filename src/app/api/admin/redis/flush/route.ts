import { NextResponse } from "next/server";

import { requireSuperAdmin } from "../../../../../utils/Auth/Auth.requireRole.util";
import { flushRedisCache } from "../../../../../lib/Redis/redisAdmin.util";
import { getPool } from "../../../../../lib/Database/main.db";
import { auditLog } from "../../../../../services/AuditLog.service";

export const dynamic = "force-dynamic";

/**
 * POST /api/admin/redis/flush
 *
 * Deletes every key currently stored in Redis (storefront caches, operational
 * keys and all environments) and reports how many were removed. Super-admin
 * only; the flush is written to the audit log.
 */
export async function POST() {
  const guard = await requireSuperAdmin({
    label: "POST /api/admin/redis/flush",
  });
  if (!guard.ok) return guard.response;

  try {
    const deletedKeys = await flushRedisCache();

    try {
      const pool = await getPool();
      await auditLog.log(pool, {
        userId: guard.session.user.id ?? null,
        action: "DELETE",
        entityType: "SYSTEM",
        entityId: "redis_cache",
        description: `Flushed all Redis keys (${deletedKeys} keys) from Redis Control.`,
        metadata: { deletedKeys },
      });
    } catch {
      /* audit must never break the response */
    }

    return NextResponse.json({ ok: true, deletedKeys });
  } catch (err) {
    console.error("[ADMIN REDIS - FLUSH]", err);
    return NextResponse.json(
      { error: "Could not flush the Redis cache" },
      { status: 500 },
    );
  }
}
