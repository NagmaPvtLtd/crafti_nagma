import { NextRequest } from "next/server";
import type { RowDataPacket } from "mysql2/promise";

import { getPool } from "../../../../lib/Database/main.db";
import { auditLog } from "../../../../services/AuditLog.service";
import type {
  DiscountAppliesTo,
  DiscountValueType,
  DiscountView,
} from "../../../../types/Discount/discount.types";
import {
  apiError,
  invalidInput,
  isDuplicateEntry,
  noStore,
} from "../../../../utils/Api/apiResponse.util";
import { requireManager } from "../../../../utils/Auth/Auth.requireRole.util";
import { istSqlToUtcSql } from "../../../../utils/Discount/discountTime.util";
import { validateDiscountConditions } from "../../../../utils/Discount/conditionCheckers.util";
import {
  normalizeDiscountCode,
  parseJsonObject,
  type DiscountRow,
} from "../../../../utils/Discount/discountValidation.util";
import { generateULID } from "../../../../utils/generateULID.util";
import { getCurrentDateTime } from "../../../../utils/ValueFetcher/getDateTime.util";
import {
  adminDiscountCreateSchema,
  adminDiscountListQuerySchema,
  type AdminDiscountListResponse,
} from "../../../../utils/zod/discount/discount.zod";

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

interface CountRow extends RowDataPacket {
  total: number | string;
}

/**
 * Lists discount coupons with search, status filter and paging.
 *
 * @async
 * @function GET
 * @description Reads the `discounts` table for the manager discount page and maps every
 *              row to its view shape with amounts in paise. Supports a code search and an
 *              active/inactive status filter; rows are ordered by priority, then newest,
 *              then id. Read-only: no writes, no transaction.
 *
 * @param {NextRequest} req - The incoming HTTP request with query parameters
 * @query {string} [search] - Code substring filter, `code LIKE %search%` (max 100 chars, default: "")
 * @query {string} [status] - "all", "active" or "inactive" (default: "all")
 * @query {number} [page] - Page number, 1-10000 (default: 1)
 * @query {number} [limit] - Page size, 1-100 (default: 25)
 *
 * @returns {Promise<NextResponse>} `no-store` JSON response with:
 *   - ok: always `true`
 *   - generatedAt: ISO timestamp of the response
 *   - query: the applied `search`, `status`, `page` and `limit`
 *   - pagination: `page`, `limit`, `total` and `totalPages`
 *   - discounts: coupon views ordered by `priority DESC, created_at DESC, id DESC`
 *
 * @throws {400} Validation error - query values fail `adminDiscountListQuerySchema`
 * @throws {401} Unauthorized - no session
 * @throws {401} Your session is no longer active. Please sign in again. - revoked or expired session
 * @throws {403} Forbidden - role below manager
 * @throws {403} Account is not active - banned or suspended account
 * @throws {500} Could not load discounts - a database query failed
 *
 * @description Workflow:
 *   1. Initialize server and database connection
 *   2. Require a manager and return the guard response when it fails
 *   3. Read `search`, `status`, `page` and `limit` from the URL and validate them with
 *      `adminDiscountListQuerySchema`
 *   4. Build the `WHERE` clause: `code LIKE ?` for `search` and `is_active = TRUE`/`FALSE`
 *      for the active/inactive status filter
 *   5. Count the matching rows for `pagination.total`
 *   6. Select the page of rows ordered by `priority DESC, created_at DESC, id DESC` with
 *      `LIMIT ? OFFSET ?`
 *   7. Map each row to `DiscountView` (numbers parsed, `conditions` parsed from JSON)
 *   8. Return 200 `no-store` response with `ok`, `generatedAt`, `query`, `pagination` and
 *      `discounts`
 *   9. Release the connection in `finally`
 */
export async function GET(req: NextRequest) {
  const guard = await requireManager({ label: "GET /api/manager/discounts" });
  if (!guard.ok) return guard.response;

  const url = new URL(req.url);
  const statusRaw = (url.searchParams.get("status") ?? "").trim();
  const pageRaw = (url.searchParams.get("page") ?? "").trim();
  const limitRaw = (url.searchParams.get("limit") ?? "").trim();

  const parsed = adminDiscountListQuerySchema.safeParse({
    search: (url.searchParams.get("search") ?? "").trim(),
    ...(statusRaw ? { status: statusRaw } : {}),
    ...(pageRaw ? { page: pageRaw } : {}),
    ...(limitRaw ? { limit: limitRaw } : {}),
  });
  if (!parsed.success) {
    return invalidInput(parsed.error.flatten().fieldErrors);
  }

  const { search, status, page, limit } = parsed.data;
  const offset = (page - 1) * limit;

  const where: string[] = [];
  const params: unknown[] = [];

  if (search) {
    where.push("code LIKE ?");
    params.push(`%${search}%`);
  }
  if (status === "active") where.push("is_active = TRUE");
  if (status === "inactive") where.push("is_active = FALSE");

  const whereSql = where.length > 0 ? `WHERE ${where.join(" AND ")}` : "";

  let conn;
  try {
    const pool = await getPool();
    conn = await pool.getConnection();

    const [countRows] = await conn.query<CountRow[]>(
      `SELECT COUNT(*) AS total FROM discounts ${whereSql}`,
      params,
    );
    const total = Number(countRows[0]?.total ?? 0);

    const [rows] = await conn.query<DiscountRow[]>(
      `SELECT ${DISCOUNT_COLUMNS}
         FROM discounts
         ${whereSql}
        ORDER BY priority DESC, created_at DESC, id DESC
        LIMIT ? OFFSET ?`,
      [...params, limit, offset],
    );

    const payload: AdminDiscountListResponse = {
      ok: true,
      generatedAt: new Date().toISOString(),
      query: { search, status, page, limit },
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
      discounts: rows.map(mapDiscountRow),
    };

    return noStore(payload);
  } catch (err) {
    console.error("[ADMIN DISCOUNTS - GET]", err);
    return apiError(500, "SERVER_ERROR", "Could not load discounts");
  } finally {
    conn?.release();
  }
}

/**
 * Creates a discount coupon and records an audit entry.
 *
 * @async
 * @function POST
 * @description Validates the coupon with `adminDiscountCreateSchema`, normalises the code
 *              to upper case, validates its conditions against the condition checkers and
 *              converts the India-time `startsAt`/`endsAt` values to UTC before saving.
 *              Inserts the `discounts` row and a `created` row in `discount_audit_logs` in
 *              one transaction, then writes an audit log row after the commit. A duplicate
 *              code is answered with a 400 on `code`.
 *
 * @param {NextRequest} req - The incoming HTTP request with a JSON body
 *
 * @body {string} code - Coupon code (2-64 chars, letters, numbers, hyphens or underscores, stored upper case)
 * @body {string} appliesTo - "items_subtotal", "delivery_fee" or "razorpay_fee"
 * @body {string} valueType - "flat" (paise) or "percent" (1-100%)
 * @body {number} value - Flat amount in paise or percent in basis points (100-10000)
 * @body {number} [maxDiscount] - Maximum discount in paise for a percent coupon; not allowed for flat (default: null)
 * @body {object} [conditions] - Known condition keys with valid values, e.g. `{ newUserOnly: true }` (default: {})
 * @body {number} [usageLimit] - Total redemption limit across shoppers (default: null)
 * @body {number} [perUserLimit] - Redemption limit per shopper (default: null)
 * @body {number} [priority] - Sort priority, -1000000 to 1000000 (default: 0)
 * @body {string} [startsAt] - India-time start "YYYY-MM-DD HH:MM:SS", saved as UTC (default: null)
 * @body {string} [endsAt] - India-time end "YYYY-MM-DD HH:MM:SS", must be after `startsAt`, saved as UTC (default: null)
 * @body {boolean} [isActive] - Whether the coupon can be applied (default: true)
 *
 * @returns {Promise<NextResponse>} `no-store` 201 JSON response with:
 *   - ok: always `true`
 *   - discount: the created coupon view (times in UTC)
 *
 * @throws {400} Validation error - the body fails `adminDiscountCreateSchema`, a condition is unknown or has a bad value, or the code already exists (`code`)
 * @throws {401} Unauthorized - no session
 * @throws {401} Your session is no longer active. Please sign in again. - revoked or expired session
 * @throws {401} Sign in again to manage discounts - session has no user id
 * @throws {403} Forbidden - role below manager
 * @throws {403} Account is not active - banned or suspended account
 * @throws {500} Could not create the discount - a database query failed
 *
 * @description Workflow:
 *   1. Initialize server and database connection
 *   2. Require a manager and return the guard response when it fails
 *   3. Read the manager id from the session; return 401 when it is missing
 *   4. Parse the JSON body and validate it with `adminDiscountCreateSchema`
 *   5. Validate `conditions` with `validateDiscountConditions`
 *   6. Normalise the code to upper case and generate the id with `generateULID("dsc")`
 *   7. Convert `startsAt` and `endsAt` from India time to UTC with `istSqlToUtcSql`
 *   8. Open a connection, begin a transaction and insert the `discounts` row
 *   9. Insert the `created` row into `discount_audit_logs`
 *   10. Commit the transaction
 *   11. Write the `CREATE`/`DISCOUNT` audit log row; swallow any audit failure
 *   12. Return 201 `no-store` response with `ok` and the created `discount`
 *   13. Roll back and answer 400 on a duplicate code, else 500, then release the connection
 */
export async function POST(req: NextRequest) {
  const guard = await requireManager({ label: "POST /api/manager/discounts" });
  if (!guard.ok) return guard.response;
  const adminId = guard.session.user.id;
  if (!adminId) {
    return apiError(401, "UNAUTHORIZED", "Sign in again to manage discounts");
  }

  const body = await req.json().catch(() => null);
  const parsed = adminDiscountCreateSchema.safeParse(body);
  if (!parsed.success) {
    return invalidInput(parsed.error.flatten().fieldErrors);
  }

  const conditions = validateDiscountConditions(parsed.data.conditions);
  if (!conditions.ok) {
    return invalidInput({ conditions: [conditions.message] });
  }

  const input = parsed.data;
  const code = normalizeDiscountCode(input.code);
  const id = generateULID("dsc");
  const now = getCurrentDateTime();
  const newValues = {
    id,
    code,
    applies_to: input.appliesTo as DiscountAppliesTo,
    value_type: input.valueType as DiscountValueType,
    value: input.value,
    max_discount: input.maxDiscount,
    conditions: conditions.conditions,
    usage_limit: input.usageLimit,
    per_user_limit: input.perUserLimit,
    priority: input.priority,
    starts_at: istSqlToUtcSql(input.startsAt),
    ends_at: istSqlToUtcSql(input.endsAt),
    is_active: input.isActive,
    created_at: now,
    updated_at: null,
  };

  let pool;
  let conn;
  try {
    pool = await getPool();
    conn = await pool.getConnection();
    await conn.beginTransaction();

    await conn.query(
      `INSERT INTO discounts
              (id, code, applies_to, value_type, value, max_discount, conditions,
               usage_limit, per_user_limit, priority, starts_at, ends_at,
               is_active, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`,
      [
        id,
        code,
        newValues.applies_to,
        newValues.value_type,
        newValues.value,
        newValues.max_discount,
        JSON.stringify(newValues.conditions),
        newValues.usage_limit,
        newValues.per_user_limit,
        newValues.priority,
        newValues.starts_at,
        newValues.ends_at,
        newValues.is_active,
        now,
      ],
    );

    await conn.query(
      `INSERT INTO discount_audit_logs
              (id, admin_id, discount_id, action, old_values, new_values, created_at)
       VALUES (?, ?, ?, 'created', NULL, ?, ?)`,
      [generateULID("dal"), adminId, id, JSON.stringify(newValues), now],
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
    console.error("[ADMIN DISCOUNTS - POST]", err);
    return apiError(500, "SERVER_ERROR", "Could not create the discount");
  } finally {
    conn?.release();
  }

  try {
    await auditLog.log(pool, {
      userId: adminId,
      action: "CREATE",
      entityType: "DISCOUNT",
      entityId: id,
      description: `Discount ${code} created`,
      metadata: { code, appliesTo: newValues.applies_to, valueType: newValues.value_type, value: newValues.value },
    });
  } catch {
    /* audit must never break the response */
  }

  const view: DiscountView = {
    id,
    code,
    appliesTo: newValues.applies_to,
    valueType: newValues.value_type,
    value: newValues.value,
    maxDiscountPaise: newValues.max_discount,
    conditions: conditions.conditions,
    usageLimit: newValues.usage_limit,
    perUserLimit: newValues.per_user_limit,
    priority: newValues.priority,
    startsAt: newValues.starts_at,
    endsAt: newValues.ends_at,
    isActive: newValues.is_active,
    createdAt: now,
    updatedAt: null,
  };

  return noStore({ ok: true, discount: view }, { status: 201 });
}
