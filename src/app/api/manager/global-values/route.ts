import { NextRequest } from "next/server";
import type { RowDataPacket } from "mysql2";

import {
  invalidInput,
  isDuplicateEntry,
  noStore,
} from "../../../../utils/Api/apiResponse.util";
import { requireManager } from "../../../../utils/Auth/Auth.requireRole.util";
import { getPool } from "../../../../lib/Database/main.db";
import { getCurrentDateTime } from "../../../../utils/ValueFetcher/getDateTime.util";
import { generateULID } from "../../../../utils/generateULID.util";
import { auditLog } from "../../../../services/AuditLog.service";
import {
  globalValueCreateSchema,
  type GlobalValueItem,
  type GlobalValueListResponse,
  type GlobalValueMutationResponse,
} from "../../../../utils/GlobalValues/globalValues.zod";

/* -------------------------------------------------------------------------- */
/*  Row types                                                                 */
/* -------------------------------------------------------------------------- */

interface GlobalValueRow extends RowDataPacket {
  id: string;
  title: string;
  description: string;
  value: string;
  is_active: number | boolean;
  created_at: string;
  updated_at: string | null;
}

const SELECT_COLUMNS = `id, title, description, value, is_active, created_at, updated_at`;

/** Maps a database row to the API shape (`is_active` is a 0/1 in MySQL). */
function mapRow(row: GlobalValueRow): GlobalValueItem {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    value: row.value,
    isActive: Boolean(row.is_active),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/* -------------------------------------------------------------------------- */
/*  GET /api/manager/global-values                                            */
/*  Every value, optionally filtered by a search term.                        */
/* -------------------------------------------------------------------------- */

/**
 * Lists every global value so a manager can see and edit the store's figures.
 *
 * @async
 * @function GET
 * @description Manager-only read of `global_values`. An optional `search`
 *              narrows by partial title, description or value — the database
 *              collation decides case-insensitivity. `total` and `active` are
 *              computed before the search filter is applied only for `total`;
 *              `active` counts the rows in this response, so the page's stat
 *              strip always matches what is on screen.
 *
 * @param {NextRequest} req - The incoming HTTP request
 *
 * @query {string} [search] - Partial title / description / value to filter by
 *
 * @returns {Promise<NextResponse>} JSON response with:
 *   - ok: `true`
 *   - values: each `{ id, title, description, value, isActive, createdAt, updatedAt }`,
 *             ordered by title
 *   - total: number of values in this response
 *   - active: how many of those are active
 *
 * @throws {401} Unauthorized - No session, or a session without a user id
 * @throws {403} Forbidden - Account not active, no role, or role below manager
 * @throws {500} "Could not load the global values" - Database failure
 *
 * @description Workflow:
 *   1. Initialize the manager guard (session, active status, role rank)
 *   2. Read and trim `search` and build its `LIKE` pattern
 *   3. Initialize the database pool and take a connection
 *   4. Select `global_values`, filtered by title / description / value, ordered by title
 *   5. Map every row to `GlobalValueItem` and count the active ones
 *   6. Return 200 with `ok`, `values`, `total` and `active`, never cached
 *   7. Release the connection in `finally`
 */
export async function GET(req: NextRequest) {
  const guard = await requireManager({
    label: "GET /api/manager/global-values",
  });
  if (!guard.ok) return guard.response;

  const search = (req.nextUrl.searchParams.get("search") ?? "").trim();
  const like = `%${search}%`;

  const pool = await getPool();
  const conn = await pool.getConnection();

  try {
    const [rows] = await conn.query<GlobalValueRow[]>(
      `SELECT ${SELECT_COLUMNS}
         FROM global_values
        WHERE ? = '' OR title LIKE ? OR description LIKE ? OR value LIKE ?
        ORDER BY title ASC
        LIMIT 500`,
      [search, like, like, like],
    );

    const values = rows.map(mapRow);
    const payload: GlobalValueListResponse = {
      ok: true,
      values,
      total: values.length,
      active: values.filter((item) => item.isActive).length,
    };

    return noStore(payload);
  } catch (err) {
    console.error("[GLOBAL VALUES - GET]", err);
    return noStore(
      { error: "Could not load the global values" },
      { status: 500 },
    );
  } finally {
    conn.release();
  }
}

/* -------------------------------------------------------------------------- */
/*  POST /api/manager/global-values                                           */
/*  Creates one value; the title is the unique key the code reads.            */
/* -------------------------------------------------------------------------- */

/**
 * Creates a global value.
 *
 * @async
 * @function POST
 * @description Validates the body with `globalValueCreateSchema`: `title` is
 *              trimmed and upper-cased with spaces turned into underscores
 *              (`offline orders count` → `OFFLINE_ORDERS_COUNT`), `description`
 *              and `value` are trimmed, and `isActive` defaults to `true`. The
 *              title is unique — a second row with the same title is refused
 *              with 400 so `getValueByTitle` can never be ambiguous, and a row
 *              being turned off is what `isActive` is for. A successful insert
 *              writes a CREATE / `GLOBAL_VALUE` audit entry.
 *
 * @param {NextRequest} req - The incoming HTTP request with a JSON body
 *
 * @body {string} title - The key the code asks for (1–100 characters)
 * @body {string} description - The manager-facing label (1–255 characters)
 * @body {string} value - The stored value (1–255 characters)
 * @body {boolean} [isActive=true] - Whether the store reads this value
 *
 * @returns {Promise<NextResponse>} JSON response with:
 *   - ok: `true`
 *   - message: "Global value created"
 *   - value: the created row
 *
 * @throws {400} Validation failed - Empty or over-long field, or a title already in use
 * @throws {401} Unauthorized - No session, or a session without a user id
 * @throws {403} Forbidden - Account not active, no role, or role below manager
 * @throws {500} "Could not create the global value" - Database failure
 *
 * @description Workflow:
 *   1. Initialize the manager guard and read the manager id, returning 401 when missing
 *   2. Parse the JSON body and validate it with `globalValueCreateSchema`
 *   3. Initialize the database pool and take a connection
 *   4. Refuse with 400 when another row already uses the title
 *   5. Generate the `gvl` ULID and the timestamp and insert the row
 *   6. Write a CREATE / `GLOBAL_VALUE` audit entry, swallowing audit errors
 *   7. Return 201 with the created row
 *   8. On `ER_DUP_ENTRY` answer 400 (a concurrent insert won the title); otherwise 500
 *   9. Release the connection in `finally`
 */
export async function POST(req: NextRequest) {
  const guard = await requireManager({
    label: "POST /api/manager/global-values",
  });
  if (!guard.ok) return guard.response;

  const managerId = guard.session.user.id;
  if (!managerId) {
    return noStore({ error: "Unauthorized" }, { status: 401 });
  }

  const json = await req.json().catch(() => null);
  const parsed = globalValueCreateSchema.safeParse(json);
  if (!parsed.success) {
    return invalidInput(parsed.error.flatten().fieldErrors);
  }

  const { title, description, value, isActive } = parsed.data;
  const pool = await getPool();
  const conn = await pool.getConnection();

  try {
    const [existing] = await conn.query<GlobalValueRow[]>(
      `SELECT id FROM global_values WHERE title = ? LIMIT 1`,
      [title],
    );
    if (existing[0]) {
      return invalidInput({
        title: ["Another global value already uses this title"],
      });
    }

    const id = generateULID("gvl");
    const now = getCurrentDateTime();

    await conn.query(
      `INSERT INTO global_values
         (id, title, description, value, is_active,
          created_by, updated_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, NULL, ?, NULL)`,
      [id, title, description, value, isActive, managerId, now],
    );

    try {
      await auditLog.log(pool, {
        userId: managerId,
        action: "CREATE",
        entityType: "GLOBAL_VALUE",
        entityId: id,
        description: `Global value created. [id=${id}, title=${title}, value=${value}, active=${isActive}]`,
      });
    } catch {
      /* audit must never break the response */
    }

    const created: GlobalValueMutationResponse = {
      ok: true,
      message: "Global value created",
      value: {
        id,
        title,
        description,
        value,
        isActive,
        createdAt: now,
        updatedAt: null,
      },
    };

    return noStore(created, { status: 201 });
  } catch (err) {
    if (isDuplicateEntry(err)) {
      return invalidInput({
        title: ["Another global value already uses this title"],
      });
    }
    console.error("[GLOBAL VALUES - POST]", err);
    return noStore(
      { error: "Could not create the global value" },
      { status: 500 },
    );
  } finally {
    conn.release();
  }
}
