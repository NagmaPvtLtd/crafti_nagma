import { NextResponse } from "next/server";
import { setting } from "../../../../services/Setting.service";
import { requireSuperAdmin } from "../../../../utils/Auth/Auth.requireRole.util";
import { getPool } from "../../../../lib/Database/main.db";
import type { SettingRow } from "../../../../types/Setting/setting.types";

/**
 * GET /api/admin/settings
 * List every setting toggle, ordered by field name.
 */
/**
 * Lists every setting toggle, ordered by field name.
 *
 * @async
 * @function GET
 * @description Reads `setting_toggle` straight from MySQL (no Redis read) behind the admin
 *              super-admin guard and normalizes `active` and `save_in_redis` to booleans.
 *              There is no create route: every toggle comes from `BACKEND_SETTING_KEYS`
 *              in `src/services/Setting.service.ts`, and `ensureBackendSettings` writes
 *              the rows that are missing.
 *
 * @returns {Promise<NextResponse>} JSON response with:
 *   - settings: array of `{ field_name, active, save_in_redis }`
 *
 * @throws {401} Unauthorized - No session
 * @throws {403} Forbidden - Account not active, no role, or role below super_admin
 * @throws {500} Database failure while reading `setting_toggle`
 *
 * @description Workflow:
 *   1. Initialize the super-admin guard (session, active status, role rank)
 *   2. Initialize the database pool
 *   3. Create every registry key that has no row yet, with its default value
 *   4. Select `field_name`, `active`, `save_in_redis` ordered by `field_name` ascending
 *   5. Normalize both flags to booleans
 *   6. Return 200 response with the settings list
 */
export async function GET() {
  const guard = await requireSuperAdmin({ label: "GET /api/admin/settings" });
  if (!guard.ok) return guard.response;

  try {
    const p = await getPool();

    /* A backend key added to the code registry has no row yet; create the
       missing ones first so the new toggle shows on this page at once. */
    await setting.ensureBackendSettings(p);

    const [rows] = await p.query<SettingRow[]>(
      `SELECT field_name, active, save_in_redis
         FROM setting_toggle
        ORDER BY field_name ASC`,
    );

    return NextResponse.json({
      settings: rows.map((r) => ({
        field_name: r.field_name,
        active: Boolean(r.active),
        save_in_redis: Boolean(r.save_in_redis),
      })),
    });
  } catch (err) {
    console.error("[settings] GET failed:", err);
    return NextResponse.json({ error: "Internal error" }, { status: 500 });
  }
}
