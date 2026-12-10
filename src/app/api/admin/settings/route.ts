import { NextRequest, NextResponse } from "next/server";
import { auditLog } from "../../../../services/AuditLog.service";
import { setting } from "../../../../services/Setting.service";
import { requireSuperAdmin } from "../../../../utils/Auth/Auth.requireRole.util";
import { getPool } from "../../../../lib/Database/main.db";
import { createSettingSchema } from "../../../../utils/zod/setting.validator.zod";
import type { SettingRow } from "../../../../types/Setting/setting.types";

/** Namespace of the toggles that gate customer login — a flip here can deny the whole store. */
const LOGIN_GATE_PREFIX = "backend:";

/** True when a toggle name lands in the login-gate namespace. */
function isLoginGate(fieldName: string): boolean {
  return fieldName.toLowerCase().startsWith(LOGIN_GATE_PREFIX);
}

/**
 * Second key for the login-gate toggles: every create / update / delete that
 * flips a `backend:*` toggle leaves one extra SYSTEM audit entry on top of the
 * row-level entry, so "at least one setting was flipped" is always its own
 * line in the audit trail.
 *
 * @returns {Promise<void>} Resolves once the entry is written (failures are
 *          swallowed by `auditLog.log`, matching the route's other entries)
 */
async function logLoginGateFlip(
  p: Awaited<ReturnType<typeof getPool>>,
  userId: string | null,
  action: "CREATE" | "UPDATE" | "DELETE",
  fieldName: string,
  details: Record<string, unknown>,
): Promise<void> {
  if (!isLoginGate(fieldName)) return;
  await auditLog.log(p, {
    userId,
    action,
    entityType: "SYSTEM",
    entityId: fieldName,
    description: `Login gate "${fieldName}" flipped (${action})`,
    metadata: { loginGate: true, ...details },
  });
}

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
 *   3. Select `field_name`, `active`, `save_in_redis` ordered by `field_name` ascending
 *   4. Normalize both flags to booleans
 *   5. Return 200 response with the settings list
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

/**
 * POST /api/admin/settings
 * Create a new setting toggle.
 */
/**
 * Creates a new setting toggle.
 *
 * @async
 * @function POST
 * @description Validates the body with `createSettingSchema`, which trims and lowercases the
 *              name and requires 3-100 characters matching `^[a-z][a-z0-9_:]{2,99}$`.
 *              A duplicate name is refused with 409 before writing. The insert goes through
 *              `setting.create`, which also merges the row into the Redis settings map when
 *              `save_in_redis` is true, and the write is audited with `auditLog.log`.
 *
 * @param {NextRequest} req - The incoming HTTP request with a JSON body
 * @body {string} field_name - Toggle name (trimmed, lowercased, 3-100 chars of a-z, 0-9, `_`
 *                             or `:`, starting with a letter; namespaced like
 *                             `backend:login`)
 * @body {boolean} [active] - Initial state (optional, default: `true`)
 * @body {boolean} [save_in_redis] - Cache this toggle in Redis (optional, default: `true`)
 *
 * @returns {Promise<NextResponse>} JSON response with:
 *   - setting: the created `{ field_name, active, save_in_redis }`
 *
 * @throws {400} Invalid JSON, or the body fails `createSettingSchema`
 * @throws {401} Unauthorized - No session
 * @throws {403} Forbidden - Account not active, no role, or role below super_admin
 * @throws {409} A toggle with that `field_name` already exists
 * @throws {500} Database failure while reading or inserting `setting_toggle`
 *
 * @description Workflow:
 *   1. Initialize the super-admin guard (session, active status, role rank)
 *   2. Parse the JSON body, returning 400 when it is not valid JSON
 *   3. Validate with `createSettingSchema`, returning field errors on failure
 *   4. Initialize the database pool
 *   5. Look for an existing row with the same `field_name` and return 409 when found
 *   6. Insert the toggle through `setting.create` (merges the Redis map when cacheable)
 *   7. Write a CREATE / SYSTEM audit log entry for the new toggle
 *   8. Return 201 response with the created setting
 */
export async function POST(req: NextRequest) {
  const guard = await requireSuperAdmin({ label: "POST /api/admin/settings" });
  if (!guard.ok) return guard.response;

  try {
    const body = await req.json().catch(() => null);
    if (!body) {
      return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
    }

    const parsed = createSettingSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: "Validation failed",
          issues: parsed.error.flatten().fieldErrors,
        },
        { status: 400 },
      );
    }

    const { field_name, active, save_in_redis } = parsed.data;
    const p = await getPool();

    const [existing] = await p.query<SettingRow[]>(
      `SELECT field_name FROM setting_toggle WHERE field_name = ? LIMIT 1`,
      [field_name],
    );
    if (existing.length > 0) {
      return NextResponse.json(
        { error: `Setting "${field_name}" already exists` },
        { status: 409 },
      );
    }

    const created = await setting.create(p, field_name, active, save_in_redis);

    await auditLog.log(p, {
      userId: guard.session.user.id ?? null,
      action: "CREATE",
      entityType: "SYSTEM",
      entityId: field_name,
      description: `Created setting toggle "${field_name}"`,
      metadata: created,
    });

    await logLoginGateFlip(
      p,
      guard.session.user.id ?? null,
      "CREATE",
      field_name,
      {
        after: {
          active: Boolean(created.active),
          save_in_redis: Boolean(created.save_in_redis),
        },
      },
    );

    return NextResponse.json({ setting: created }, { status: 201 });
  } catch (err) {
    console.error("[settings] POST failed:", err);
    return NextResponse.json({ error: "Internal error" }, { status: 500 });
  }
}
