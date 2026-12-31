import { NextRequest } from "next/server";
import type { PoolConnection, RowDataPacket } from "mysql2/promise";

import { getPool } from "../../../../../lib/Database/main.db";
import { auditLog } from "../../../../../services/AuditLog.service";
import type { DiscountView } from "../../../../../types/Discount/discount.types";
import {
  apiError,
  invalidInput,
  isDuplicateEntry,
  noStore,
} from "../../../../../utils/Api/apiResponse.util";
import { requireManager } from "../../../../../utils/Auth/Auth.requireRole.util";
import { istSqlToUtcSql } from "../../../../../utils/Discount/discountTime.util";
import { validateDiscountConditions } from "../../../../../utils/Discount/conditionCheckers.util";
import {
  normalizeDiscountCode,
  parseJsonObject,
  type DiscountRow,
} from "../../../../../utils/Discount/discountValidation.util";
import { generateULID } from "../../../../../utils/generateULID.util";
import { getCurrentDateTime } from "../../../../../utils/ValueFetcher/getDateTime.util";
import {
  adminDiscountCreateSchema,
  adminDiscountUpdateSchema,
  discountParamsSchema,
} from "../../../../../utils/zod/discount/discount.zod";

const DISCOUNT_COLUMNS = `id, code, applies_to, value_type, value, max_discount,
       conditions, usage_limit, per_user_limit, priority,
       DATE_FORMAT(starts_at, '%Y-%m-%d %H:%i:%s') AS starts_at,
       DATE_FORMAT(ends_at, '%Y-%m-%d %H:%i:%s') AS ends_at,
       is_active, created_at, updated_at`;

function mapDiscountRow(row: DiscountRow): DiscountView {
  return {
    id: row.id,
    code: row.code,
    appliesTo: row.applies_to,
    valueType: row.value_type,
    value: Number(row.value),
    maxDiscountPaise:
      row.max_discount === null || row.max_discount === undefined
        ? null
        : Number(row.max_discount),
    conditions: parseJsonObject(row.conditions),
    usageLimit:
      row.usage_limit === null || row.usage_limit === undefined
        ? null
        : Number(row.usage_limit),
    perUserLimit:
      row.per_user_limit === null || row.per_user_limit === undefined
        ? null
        : Number(row.per_user_limit),
    priority: Number(row.priority ?? 0),
    startsAt: row.starts_at ?? null,
    endsAt: row.ends_at ?? null,
    isActive: Boolean(row.is_active),
    createdAt: String(row.created_at),
    updatedAt: row.updated_at ? String(row.updated_at) : null,
  };
}

function rowAuditValues(row: DiscountRow): Record<string, unknown> {
  return {
    id: row.id,
    code: row.code,
    applies_to: row.applies_to,
    value_type: row.value_type,
    value: Number(row.value),
    max_discount:
      row.max_discount === null || row.max_discount === undefined
        ? null
        : Number(row.max_discount),
    conditions: parseJsonObject(row.conditions),
    usage_limit:
      row.usage_limit === null || row.usage_limit === undefined
        ? null
        : Number(row.usage_limit),
    per_user_limit:
      row.per_user_limit === null || row.per_user_limit === undefined
        ? null
        : Number(row.per_user_limit),
    priority: Number(row.priority ?? 0),
    starts_at: row.starts_at ?? null,
    ends_at: row.ends_at ?? null,
    is_active: Boolean(row.is_active),
    created_at: String(row.created_at),
    updated_at: row.updated_at ? String(row.updated_at) : null,
  };
}

async function lockDiscount(
  conn: PoolConnection,
  discountId: string,
): Promise<DiscountRow | null> {
  const [rows] = await conn.query<DiscountRow[]>(
    `SELECT ${DISCOUNT_COLUMNS}
       FROM discounts
      WHERE id = ?
      LIMIT 1
      FOR UPDATE`,
    [discountId],
  );
  return rows[0] ?? null;
}

/**
 * Fetches one discount coupon by id.
 *
 * @async
 * @function GET
 * @description Decodes and validates the `discountId` segment with `discountParamsSchema`,
 *              then reads the single `discounts` row mapped to its view shape with amounts
 *              in paise (times are returned as stored in UTC). Read-only: no writes, no
 *              transaction.
 *
 * @param {NextRequest} _req - Unused
 * @param {Object} context - Next.js route context
 * @param {Promise<{ discountId: string }>} context.params - Coupon row id (10-40 chars)
 *
 * @returns {Promise<NextResponse>} `no-store` JSON response with:
 *   - ok: always `true`
 *   - discount: the coupon view
 *
 * @throws {400} Validation error - `discountId` is shorter than 10 or longer than 40 chars
 * @throws {401} Unauthorized - no session
 * @throws {401} Your session is no longer active. Please sign in again. - revoked or expired session
 * @throws {403} Forbidden - role below manager
 * @throws {403} Account is not active - banned or suspended account
 * @throws {404} Discount not found - no row matches the id
 * @throws {500} Could not load the discount - a database query failed
 *
 * @description Workflow:
 *   1. Initialize server and database connection
 *   2. Require a manager and return the guard response when it fails
 *   3. Decode and validate `discountId` with `discountParamsSchema`
 *   4. Select the `discounts` row by id
 *   5. Return 404 when no row matches
 *   6. Return 200 `no-store` response with `ok` and the mapped `discount`
 *   7. Release the connection in `finally`
 */
export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ discountId: string }> },
) {
  const guard = await requireManager({
    label: "GET /api/manager/discounts/[discountId]",
  });
  if (!guard.ok) return guard.response;

  const params = await context.params;
  const parsedParams = discountParamsSchema.safeParse({
    discountId: decodeURIComponent(params.discountId ?? "").trim(),
  });
  if (!parsedParams.success) {
    return invalidInput(parsedParams.error.flatten().fieldErrors);
  }
  const { discountId } = parsedParams.data;

  let conn;
  try {
    const pool = await getPool();
    conn = await pool.getConnection();
    const [rows] = await conn.query<DiscountRow[]>(
      `SELECT ${DISCOUNT_COLUMNS} FROM discounts WHERE id = ? LIMIT 1`,
      [discountId],
    );
    const row = rows[0];
    if (!row) {
      return apiError(404, "NOT_FOUND", "Discount not found");
    }
    return noStore({ ok: true, discount: mapDiscountRow(row) });
  } catch (err) {
    console.error("[ADMIN DISCOUNT - GET]", err);
    return apiError(500, "SERVER_ERROR", "Could not load the discount");
  } finally {
    conn?.release();
  }
}

/**
 * Updates one discount coupon and records the change in the audit trail.
 *
 * @async
 * @function PATCH
 * @description Applies a partial update: the sent fields are merged over the locked row,
 *              the merged coupon is re-validated with `adminDiscountCreateSchema` and its
 *              conditions are validated again, and any sent `startsAt`/`endsAt` values are
 *              converted from India time to UTC. Only an `isActive` change is logged as
 *              `activated` or `deactivated`; anything else is `updated`. The `discounts`
 *              write and the `discount_audit_logs` row share one transaction, the generic
 *              audit log is written after commit, and the refreshed coupon is returned.
 *
 * @param {NextRequest} req - The incoming HTTP request with a JSON body
 * @param {Object} context - Next.js route context
 * @param {Promise<{ discountId: string }>} context.params - Coupon row id (10-40 chars)
 *
 * @body {string} [code] - New coupon code (2-64 chars, stored upper case)
 * @body {string} [appliesTo] - "items_subtotal", "delivery_fee" or "razorpay_fee"
 * @body {string} [valueType] - "flat" or "percent"
 * @body {number} [value] - Flat paise or percent basis points (100-10000 for percent)
 * @body {number|null} [maxDiscount] - Cap in paise for a percent coupon; null clears it
 * @body {object} [conditions] - Replacement conditions object
 * @body {number|null} [usageLimit] - Total redemption limit; null clears it
 * @body {number|null} [perUserLimit] - Per-shopper limit; null clears it
 * @body {number} [priority] - Sort priority, -1000000 to 1000000
 * @body {string|null} [startsAt] - India-time start "YYYY-MM-DD HH:MM:SS", saved as UTC
 * @body {string|null} [endsAt] - India-time end "YYYY-MM-DD HH:MM:SS", saved as UTC
 * @body {boolean} [isActive] - Whether the coupon can be applied
 *
 * @returns {Promise<NextResponse>} `no-store` JSON response with:
 *   - ok: always `true`
 *   - discount: the updated coupon view
 *
 * @throws {400} Validation error - bad `discountId`, invalid body, no fields sent, unknown or bad conditions, or duplicate code (`code`)
 * @throws {401} Unauthorized - no session
 * @throws {401} Your session is no longer active. Please sign in again. - revoked or expired session
 * @throws {401} Sign in again to manage discounts - session has no user id
 * @throws {403} Forbidden - role below manager
 * @throws {403} Account is not active - banned or suspended account
 * @throws {404} Discount not found - no row matches the id
 * @throws {500} Could not update the discount - a database query failed
 *
 * @description Workflow:
 *   1. Initialize server and database connection
 *   2. Require a manager and return the guard response when it fails
 *   3. Read the manager id from the session; return 401 when it is missing
 *   4. Decode and validate `discountId` with `discountParamsSchema`
 *   5. Parse the JSON body with `adminDiscountUpdateSchema`; return 400 when no fields were sent
 *   6. Open a connection, begin a transaction and lock the `discounts` row `FOR UPDATE`
 *   7. Return 404 (and roll back) when the row is missing
 *   8. Merge the patch over the locked row, converting sent `startsAt`/`endsAt` values from India time to UTC
 *   9. Re-validate the merged coupon with `adminDiscountCreateSchema` and its conditions with `validateDiscountConditions`
 *   10. Normalise the code and detect whether only `isActive` changed to pick `activated`/`deactivated`
 *   11. Update the `discounts` row with all fields and `updated_at`
 *   12. Insert the audit row into `discount_audit_logs` with old and new values
 *   13. Commit the transaction
 *   14. Write the `UPDATE` or `STATUS_CHANGED` audit log row; swallow any audit failure
 *   15. Re-read the row and return 200 `no-store` response with `ok` and the updated `discount`
 *   16. Roll back and answer 400 on a duplicate code, else 500, then release the connection
 */
export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ discountId: string }> },
) {
  const guard = await requireManager({
    label: "PATCH /api/manager/discounts/[discountId]",
  });
  if (!guard.ok) return guard.response;
  const adminId = guard.session.user.id;
  if (!adminId) {
    return apiError(401, "UNAUTHORIZED", "Sign in again to manage discounts");
  }

  const params = await context.params;
  const parsedParams = discountParamsSchema.safeParse({
    discountId: decodeURIComponent(params.discountId ?? "").trim(),
  });
  if (!parsedParams.success) {
    return invalidInput(parsedParams.error.flatten().fieldErrors);
  }
  const { discountId } = parsedParams.data;

  const body = await req.json().catch(() => null);
  const parsed = adminDiscountUpdateSchema.safeParse(body);
  if (!parsed.success) {
    return invalidInput(parsed.error.flatten().fieldErrors);
  }
  if (Object.keys(parsed.data).length === 0) {
    return apiError(400, "INVALID_INPUT", "No changes were sent");
  }

  const patch = parsed.data;
  let pool;
  let conn;
  let action = "updated";
  let newValues: Record<string, unknown> | null = null;

  try {
    pool = await getPool();
    conn = await pool.getConnection();
    await conn.beginTransaction();

    const row = await lockDiscount(conn, discountId);
    if (!row) {
      await conn.rollback();
      return apiError(404, "NOT_FOUND", "Discount not found");
    }

    const oldValues = rowAuditValues(row);
    const merged = {
      code: patch.code ?? row.code,
      appliesTo: patch.appliesTo ?? row.applies_to,
      valueType: patch.valueType ?? row.value_type,
      value: patch.value ?? Number(row.value),
      maxDiscount:
        patch.maxDiscount !== undefined
          ? patch.maxDiscount
          : row.max_discount === null || row.max_discount === undefined
            ? null
            : Number(row.max_discount),
      conditions:
        patch.conditions !== undefined
          ? patch.conditions
          : parseJsonObject(row.conditions),
      usageLimit:
        patch.usageLimit !== undefined
          ? patch.usageLimit
          : row.usage_limit === null || row.usage_limit === undefined
            ? null
            : Number(row.usage_limit),
      perUserLimit:
        patch.perUserLimit !== undefined
          ? patch.perUserLimit
          : row.per_user_limit === null || row.per_user_limit === undefined
            ? null
            : Number(row.per_user_limit),
      priority: patch.priority ?? Number(row.priority ?? 0),
      startsAt:
        patch.startsAt !== undefined
          ? istSqlToUtcSql(patch.startsAt)
          : row.starts_at,
      endsAt:
        patch.endsAt !== undefined
          ? istSqlToUtcSql(patch.endsAt)
          : row.ends_at,
      isActive: patch.isActive ?? Boolean(row.is_active),
    };

    const verified = adminDiscountCreateSchema.safeParse(merged);
    if (!verified.success) {
      await conn.rollback();
      return invalidInput(verified.error.flatten().fieldErrors);
    }

    const conditions = validateDiscountConditions(verified.data.conditions);
    if (!conditions.ok) {
      await conn.rollback();
      return invalidInput({ conditions: [conditions.message] });
    }

    const code = normalizeDiscountCode(verified.data.code);
    const now = getCurrentDateTime();
    const onlyActiveChanged =
      Boolean(row.is_active) !== verified.data.isActive &&
      code === row.code &&
      verified.data.appliesTo === row.applies_to &&
      verified.data.valueType === row.value_type &&
      verified.data.value === Number(row.value) &&
      verified.data.maxDiscount === (row.max_discount === null ? null : Number(row.max_discount)) &&
      JSON.stringify(conditions.conditions) === JSON.stringify(parseJsonObject(row.conditions)) &&
      verified.data.usageLimit === (row.usage_limit === null ? null : Number(row.usage_limit)) &&
      verified.data.perUserLimit === (row.per_user_limit === null ? null : Number(row.per_user_limit)) &&
      verified.data.priority === Number(row.priority) &&
      verified.data.startsAt === row.starts_at &&
      verified.data.endsAt === row.ends_at;

    if (onlyActiveChanged) {
      action = verified.data.isActive ? "activated" : "deactivated";
    }

    await conn.query(
      `UPDATE discounts
          SET code = ?,
              applies_to = ?,
              value_type = ?,
              value = ?,
              max_discount = ?,
              conditions = ?,
              usage_limit = ?,
              per_user_limit = ?,
              priority = ?,
              starts_at = ?,
              ends_at = ?,
              is_active = ?,
              updated_at = ?
        WHERE id = ?`,
      [
        code,
        verified.data.appliesTo,
        verified.data.valueType,
        verified.data.value,
        verified.data.maxDiscount,
        JSON.stringify(conditions.conditions),
        verified.data.usageLimit,
        verified.data.perUserLimit,
        verified.data.priority,
        verified.data.startsAt,
        verified.data.endsAt,
        verified.data.isActive,
        now,
        discountId,
      ],
    );

    newValues = {
      ...oldValues,
      code,
      applies_to: verified.data.appliesTo,
      value_type: verified.data.valueType,
      value: verified.data.value,
      max_discount: verified.data.maxDiscount,
      conditions: conditions.conditions,
      usage_limit: verified.data.usageLimit,
      per_user_limit: verified.data.perUserLimit,
      priority: verified.data.priority,
      starts_at: verified.data.startsAt,
      ends_at: verified.data.endsAt,
      is_active: verified.data.isActive,
      updated_at: now,
    };

    await conn.query(
      `INSERT INTO discount_audit_logs
              (id, admin_id, discount_id, action, old_values, new_values, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        generateULID("dal"),
        adminId,
        discountId,
        action,
        JSON.stringify(oldValues),
        JSON.stringify(newValues),
        now,
      ],
    );

    await conn.commit();
  } catch (err) {
    if (conn) {
      try {
        await conn.rollback();
      } catch {
        /* the transaction may already be closed */
      }
    }
    if (isDuplicateEntry(err)) {
      return invalidInput({ code: ["This coupon code already exists"] });
    }
    console.error("[ADMIN DISCOUNT - PATCH]", err);
    return apiError(500, "SERVER_ERROR", "Could not update the discount");
  } finally {
    conn?.release();
  }

  try {
    await auditLog.log(pool, {
      userId: adminId,
      action: action === "updated" ? "UPDATE" : "STATUS_CHANGED",
      entityType: "DISCOUNT",
      entityId: discountId,
      description: `Discount ${String(newValues?.code ?? "")} ${action}`,
      metadata: { code: newValues?.code, action },
    });
  } catch {
    /* audit must never break the response */
  }

  const [rows] = await pool!.query<DiscountRow[]>(
    `SELECT ${DISCOUNT_COLUMNS} FROM discounts WHERE id = ? LIMIT 1`,
    [discountId],
  );
  const updated = rows[0];
  if (!updated) {
    return apiError(404, "NOT_FOUND", "Discount not found");
  }
  return noStore({ ok: true, discount: mapDiscountRow(updated) });
}

/**
 * Deletes one unused discount coupon and records the deletion.
 *
 * @async
 * @function DELETE
 * @description Refuses to delete a coupon that has any `discount_redemptions` row, so the
 *              redemption history stays intact; the manager is told to deactivate it
 *              instead. Otherwise the `discounts` row is deleted and a `deleted` row with
 *              the old values is inserted into `discount_audit_logs` in one transaction,
 *              then a generic audit log row is written after commit.
 *
 * @param {NextRequest} _req - Unused
 * @param {Object} context - Next.js route context
 * @param {Promise<{ discountId: string }>} context.params - Coupon row id (10-40 chars)
 *
 * @returns {Promise<NextResponse>} `no-store` JSON response with:
 *   - ok: always `true`
 *   - deleted: always `true`
 *
 * @throws {400} Validation error - `discountId` is shorter than 10 or longer than 40 chars
 * @throws {401} Unauthorized - no session
 * @throws {401} Your session is no longer active. Please sign in again. - revoked or expired session
 * @throws {401} Sign in again to manage discounts - session has no user id
 * @throws {403} Forbidden - role below manager
 * @throws {403} Account is not active - banned or suspended account
 * @throws {404} Discount not found - no row matches the id
 * @throws {409} `DISCOUNT_IN_USE` - the coupon has redemptions; deactivate it instead
 * @throws {500} Could not delete the discount - a database query failed
 *
 * @description Workflow:
 *   1. Initialize server and database connection
 *   2. Require a manager and return the guard response when it fails
 *   3. Read the manager id from the session; return 401 when it is missing
 *   4. Decode and validate `discountId` with `discountParamsSchema`
 *   5. Open a connection, begin a transaction and lock the `discounts` row `FOR UPDATE`
 *   6. Return 404 (and roll back) when the row is missing
 *   7. Count the `discount_redemptions` rows for this discount; return 409 `DISCOUNT_IN_USE` when any exist
 *   8. Delete the `discounts` row
 *   9. Insert the `deleted` row into `discount_audit_logs` with the old values and `NULL` new values
 *   10. Commit the transaction
 *   11. Write the `DELETE`/`DISCOUNT` audit log row; swallow any audit failure
 *   12. Return 200 `no-store` response with `ok` and `deleted`
 *   13. Roll back and answer 500 on error, then release the connection in `finally`
 */
export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ discountId: string }> },
) {
  const guard = await requireManager({
    label: "DELETE /api/manager/discounts/[discountId]",
  });
  if (!guard.ok) return guard.response;
  const adminId = guard.session.user.id;
  if (!adminId) {
    return apiError(401, "UNAUTHORIZED", "Sign in again to manage discounts");
  }

  const params = await context.params;
  const parsedParams = discountParamsSchema.safeParse({
    discountId: decodeURIComponent(params.discountId ?? "").trim(),
  });
  if (!parsedParams.success) {
    return invalidInput(parsedParams.error.flatten().fieldErrors);
  }
  const { discountId } = parsedParams.data;

  let pool;
  let conn;
  let deletedCode = "";
  let oldValues: Record<string, unknown> | null = null;

  try {
    pool = await getPool();
    conn = await pool.getConnection();
    await conn.beginTransaction();

    const row = await lockDiscount(conn, discountId);
    if (!row) {
      await conn.rollback();
      return apiError(404, "NOT_FOUND", "Discount not found");
    }

    const [countRows] = await conn.query<(RowDataPacket & { total: number | string })[]>(
      `SELECT COUNT(*) AS total FROM discount_redemptions WHERE discount_id = ?`,
      [discountId],
    );
    if (Number(countRows[0]?.total ?? 0) > 0) {
      await conn.rollback();
      return apiError(
        409,
        "DISCOUNT_IN_USE",
        "This coupon has redemptions. Deactivate it instead of deleting.",
      );
    }

    oldValues = rowAuditValues(row);
    deletedCode = row.code;

    await conn.query(`DELETE FROM discounts WHERE id = ?`, [discountId]);
    await conn.query(
      `INSERT INTO discount_audit_logs
              (id, admin_id, discount_id, action, old_values, new_values, created_at)
       VALUES (?, ?, ?, 'deleted', ?, NULL, ?)`,
      [
        generateULID("dal"),
        adminId,
        discountId,
        JSON.stringify(oldValues),
        getCurrentDateTime(),
      ],
    );

    await conn.commit();
  } catch (err) {
    if (conn) {
      try {
        await conn.rollback();
      } catch {
        /* the transaction may already be closed */
      }
    }
    console.error("[ADMIN DISCOUNT - DELETE]", err);
    return apiError(500, "SERVER_ERROR", "Could not delete the discount");
  } finally {
    conn?.release();
  }

  try {
    await auditLog.log(pool, {
      userId: adminId,
      action: "DELETE",
      entityType: "DISCOUNT",
      entityId: discountId,
      description: `Discount ${deletedCode} deleted`,
      metadata: { code: deletedCode, oldValues },
    });
  } catch {
    /* audit must never break the response */
  }

  return noStore({ ok: true, deleted: true });
}
