import { NextRequest } from "next/server";
import type { RowDataPacket } from "mysql2";

import { noStore } from "../../../../utils/Api/apiResponse.util";
import { requireManager } from "../../../../utils/Auth/Auth.requireRole.util";
import { getPool } from "../../../../lib/Database/main.db";
import GlobalValues from "../../../../services/GlobalValues.service";
import type {
  GlobalValueItem,
  GlobalValueListResponse,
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
 * @description Manager-only read of `global_values`. Before the read, every key
 *              in `GLOBAL_VALUE_DEFINITIONS` is created when its row is missing,
 *              so the list always matches the code registry. There is no create
 *              route for the same reason. An optional `search` narrows by
 *              partial title, description or value — the database collation
 *              decides case-insensitivity.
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
 *   4. Create every definition key that has no row yet
 *   5. Select `global_values`, filtered by title / description / value, ordered by title
 *   6. Map every row to `GlobalValueItem` and count the active ones
 *   7. Return 200 with `ok`, `values`, `total` and `active`, never cached
 *   8. Release the connection in `finally`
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
    /* A key added to the code registry has no row yet; create the missing
       ones first so the list always matches `GLOBAL_VALUE_DEFINITIONS`. */
    await GlobalValues.ensureDefinitions(conn);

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
