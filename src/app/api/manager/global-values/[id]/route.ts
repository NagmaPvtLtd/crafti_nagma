import { NextRequest } from "next/server";
import type { RowDataPacket } from "mysql2";

import {
  invalidInput,
  isDuplicateEntry,
  noStore,
} from "../../../../../utils/Api/apiResponse.util";
import { requireManager } from "../../../../../utils/Auth/Auth.requireRole.util";
import { getPool } from "../../../../../lib/Database/main.db";
import { getCurrentDateTime } from "../../../../../utils/ValueFetcher/getDateTime.util";
import { auditLog } from "../../../../../services/AuditLog.service";
import {
  globalValueUpdateSchema,
  type GlobalValueDeleteResponse,
  type GlobalValueMutationResponse,
} from "../../../../../utils/GlobalValues/globalValues.zod";

interface GlobalValueRow extends RowDataPacket {
  id: string;
  title: string;
  description: string;
  value: string;
  is_active: number | boolean;
  created_at: string;
  updated_at: string | null;
}

/* -------------------------------------------------------------------------- */
/*  PUT /api/manager/global-values/[id]                                       */
/*  Replaces one value: title, description, value and is_active.               */
/* -------------------------------------------------------------------------- */

/**
 * Replaces a global value.
 *
 * @async
 * @function PUT
 * @description Manager-only edit of one `global_values` row. The body is the
 *              whole row — `title`, `description`, `value` and `isActive` — so
 *              the page never has to send a partial patch. Renaming onto
 *              another row's title is refused with 400, and the row's `id` is
 *              unchanged, so code that already reads the value picks up the new
 *              one on its next load. A successful edit writes an UPDATE /
 *              `GLOBAL_VALUE` audit entry that names the old and new value.
 *
 * @param {NextRequest} req - The incoming HTTP request with a JSON body
 * @param {Object} context - Next.js route context
 * @param {Promise<{ id: string }>} context.params - Route parameters
 *
 * @body {string} title - The key the code asks for (1–100 characters)
 * @body {string} description - The manager-facing label (1–255 characters)
 * @body {string} value - The stored value (1–255 characters)
 * @body {boolean} isActive - Whether the store reads this value
 *
 * @returns {Promise<NextResponse>} JSON response with:
 *   - ok: `true`
 *   - message: "Global value updated"
 *   - value: the updated row
 *
 * @throws {400} "Invalid global value", validation failure, or a title already in use
 * @throws {401} Unauthorized - No session, or a session without a user id
 * @throws {403} Forbidden - Account not active, no role, or role below manager
 * @throws {404} "Global value not found" - No row with that id
 * @throws {500} "Could not update the global value" - Database failure
 *
 * @description Workflow:
 *   1. Initialize the manager guard and read the manager id, returning 401 when missing
 *   2. Await `context.params` and reject a reference shorter than 2 characters
 *   3. Parse the JSON body and validate it with `globalValueUpdateSchema`
 *   4. Initialize the database pool and take a connection
 *   5. Load the row by id, returning 404 when missing
 *   6. Refuse the rename when another row already uses the title
 *   7. Update `title`, `description`, `value`, `is_active`, `updated_by` and `updated_at`
 *   8. Write an UPDATE / `GLOBAL_VALUE` audit entry, swallowing audit errors
 *   9. Return 200 with the updated row
 *   10. On `ER_DUP_ENTRY` answer 400; otherwise 500
 *   11. Release the connection in `finally`
 */
export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const guard = await requireManager({
    label: "PUT /api/manager/global-values/[id]",
  });
  if (!guard.ok) return guard.response;

  const managerId = guard.session.user.id;
  if (!managerId) {
    return noStore({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await params;
  if (!id || id.length < 2) {
    return noStore({ error: "Invalid global value" }, { status: 400 });
  }

  const json = await req.json().catch(() => null);
  const parsed = globalValueUpdateSchema.safeParse(json);
  if (!parsed.success) {
    return invalidInput(parsed.error.flatten().fieldErrors);
  }

  const { title, description, value, isActive } = parsed.data;
  const pool = await getPool();
  const conn = await pool.getConnection();

  try {
    const [existing] = await conn.query<GlobalValueRow[]>(
      `SELECT id, title, description, value, is_active, created_at, updated_at
         FROM global_values WHERE id = ? LIMIT 1`,
      [id],
    );
    if (!existing[0]) {
      return noStore({ error: "Global value not found" }, { status: 404 });
    }

    const [collision] = await conn.query<GlobalValueRow[]>(
      `SELECT id FROM global_values WHERE title = ? AND id <> ? LIMIT 1`,
      [title, id],
    );
    if (collision[0]) {
      return invalidInput({
        title: ["Another global value already uses this title"],
      });
    }

    const now = getCurrentDateTime();

    await conn.query(
      `UPDATE global_values
          SET title = ?, description = ?, value = ?, is_active = ?,
              updated_by = ?, updated_at = ?
        WHERE id = ?`,
      [title, description, value, isActive, managerId, now, id],
    );

    try {
      await auditLog.log(pool, {
        userId: managerId,
        action: "UPDATE",
        entityType: "GLOBAL_VALUE",
        entityId: id,
        description: `Global value updated. [id=${id}, title=${existing[0].title} → ${title}, value=${existing[0].value} → ${value}, active=${isActive}]`,
      });
    } catch {
      /* audit must never break the response */
    }

    const updated: GlobalValueMutationResponse = {
      ok: true,
      message: "Global value updated",
      value: {
        id,
        title,
        description,
        value,
        isActive,
        createdAt: existing[0].created_at,
        updatedAt: now,
      },
    };

    return noStore(updated);
  } catch (err) {
    if (isDuplicateEntry(err)) {
      return invalidInput({
        title: ["Another global value already uses this title"],
      });
    }
    console.error("[GLOBAL VALUES - PUT]", err);
    return noStore(
      { error: "Could not update the global value" },
      { status: 500 },
    );
  } finally {
    conn.release();
  }
}

/* -------------------------------------------------------------------------- */
/*  DELETE /api/manager/global-values/[id]                                    */
/*  Removes one value.                                                         */
/* -------------------------------------------------------------------------- */

/**
 * Deletes a global value.
 *
 * @async
 * @function DELETE
 * @description Manager-only delete of one `global_values` row. Deleting is what
 *              removes a key the store reads; to keep the row but stop the store
 *              using it, set `isActive` to `false` with PUT instead. The removal
 *              writes a DELETE / `GLOBAL_VALUE` audit entry.
 *
 * @param {NextRequest} _req - The incoming HTTP request (unused)
 * @param {Object} context - Next.js route context
 * @param {Promise<{ id: string }>} context.params - Route parameters
 *
 * @returns {Promise<NextResponse>} JSON response with:
 *   - ok: `true`
 *   - message: "Global value deleted"
 *   - deletedId: the removed row id
 *
 * @throws {400} "Invalid global value" - Reference shorter than 2 characters
 * @throws {401} Unauthorized - No session, or a session without a user id
 * @throws {403} Forbidden - Account not active, no role, or role below manager
 * @throws {404} "Global value not found" - No row with that id
 * @throws {500} "Could not delete the global value" - Database failure
 *
 * @description Workflow:
 *   1. Initialize the manager guard and read the manager id, returning 401 when missing
 *   2. Await `context.params` and reject a reference shorter than 2 characters
 *   3. Initialize the database pool and take a connection
 *   4. Load the row by id, returning 404 when missing
 *   5. Delete the `global_values` row
 *   6. Write a DELETE / `GLOBAL_VALUE` audit entry, swallowing audit errors
 *   7. Return 200 with `deletedId`
 *   8. Release the connection in `finally`
 */
export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const guard = await requireManager({
    label: "DELETE /api/manager/global-values/[id]",
  });
  if (!guard.ok) return guard.response;

  const managerId = guard.session.user.id;
  if (!managerId) {
    return noStore({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await params;
  if (!id || id.length < 2) {
    return noStore({ error: "Invalid global value" }, { status: 400 });
  }

  const pool = await getPool();
  const conn = await pool.getConnection();

  try {
    const [existing] = await conn.query<GlobalValueRow[]>(
      `SELECT id, title, description, value, is_active, created_at, updated_at
         FROM global_values WHERE id = ? LIMIT 1`,
      [id],
    );
    if (!existing[0]) {
      return noStore({ error: "Global value not found" }, { status: 404 });
    }

    await conn.query(`DELETE FROM global_values WHERE id = ?`, [id]);

    try {
      await auditLog.log(pool, {
        userId: managerId,
        action: "DELETE",
        entityType: "GLOBAL_VALUE",
        entityId: id,
        description: `Global value deleted. [id=${id}, title=${existing[0].title}, value=${existing[0].value}]`,
      });
    } catch {
      /* audit must never break the response */
    }

    const payload: GlobalValueDeleteResponse = {
      ok: true,
      message: "Global value deleted",
      deletedId: id,
    };

    return noStore(payload);
  } catch (err) {
    console.error("[GLOBAL VALUES - DELETE]", err);
    return noStore(
      { error: "Could not delete the global value" },
      { status: 500 },
    );
  } finally {
    conn.release();
  }
}
