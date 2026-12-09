import { NextRequest } from "next/server";
import type { RowDataPacket } from "mysql2/promise";

import { getPool } from "../../../../../lib/Database/main.db";
import { requireAdmin } from "../../../../../utils/Auth/Auth.requireRole.util";
import { auditLog } from "../../../../../services/AuditLog.service";
import {
  apiError,
  invalidInput,
  noStore,
} from "../../../../../utils/Api/apiResponse.util";
import {
  suggestionParamsSchema,
  suggestionStatusSchema,
} from "../../../../../utils/zod/suggestion/suggestion.zod";
import { getCurrentDateTime } from "../../../../../utils/ValueFetcher/getDateTime.util";
import type {
  AdminSuggestionDeleteResponse,
  AdminSuggestionUpdateResponse,
  SuggestionStatus,
} from "../../../../../types/Suggestion/suggestion.types";

interface SuggestionStateRow extends RowDataPacket {
  id: string;
  message: string;
  status: SuggestionStatus;
  user_id: string | null;
}

interface UserContactRow extends RowDataPacket {
  email: string;
}

type SuggestionRouteContext = { params: Promise<{ suggestionId: string }> };

/** Collapses a message into a one-line excerpt for the audit log. */
function excerpt(message: string, max = 80): string {
  const flat = message.replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max).trimEnd()}…` : flat;
}

/**
 * Moves a suggestion to any of the four statuses.
 *
 * @async
 * @function PATCH
 * @description Writes `suggestions.status` for the id in the path behind the admin guard. There
 *              is no transition rule: `pending`, `considered`, `approved` and `completed` are
 *              all reachable from all four, in either direction, because a shipped feature can
 *              regress and a wrong call should be undoable in one click. The row is read
 *              `FOR UPDATE` inside a transaction, so two admins cannot interleave a status
 *              write; sending the status it already has answers `changed: false` and writes
 *              nothing. Every real change also writes one `STATUS_CHANGED` / `SUGGESTION` row
 *              with `updated_at` and `updated_by`, so the audit log is the feature's history.
 *
 * @param {NextRequest} req - The incoming HTTP request with a JSON body
 * @param {SuggestionRouteContext} context - Next.js route context
 * @param {Promise<{ suggestionId: string }>} context.params - The suggestion to update
 *
 * @body {string} status - `pending`, `considered`, `approved` or `completed`
 *
 * @returns {Promise<NextResponse>} JSON response with:
 *   - ok: always `true`
 *   - changed: `false` when the row already had that status
 *   - status: the status now stored
 *   - updatedAt: when it last changed; `null` when nothing was written
 *
 * @throws {400} Validation failed - unknown status, or a param shorter than 2 / longer than 100
 * @throws {401} Unauthorized - no session
 * @throws {401} Your session is no longer active. Please sign in again. - revoked session
 * @throws {403} Forbidden - role below admin
 * @throws {403} Account is not active - banned or suspended account
 * @throws {404} Suggestion not found - unknown id, including one deleted meanwhile
 * @throws {500} Could not update this suggestion. - a database query failed
 *
 * @description Workflow:
 *   1. Require an admin and read the actor id for the audit entry
 *   2. Validate the route param and the body
 *   3. Open a connection and begin a transaction
 *   4. Read the row `FOR UPDATE`; 404 when it is gone
 *   5. Commit and answer `changed: false` when the status already matches
 *   6. Read the submitter's email for the audit description
 *   7. Update `status`, `updated_at` and `updated_by`, write the audit row, commit
 *   8. Release the connection and roll back on any error
 */
export async function PATCH(req: NextRequest, context: SuggestionRouteContext) {
  const guard = await requireAdmin({
    label: "PATCH /api/admin/suggestions/[suggestionId]",
  });
  if (!guard.ok) return guard.response;

  const adminId = guard.session.user.id ?? null;

  const params = await context.params;
  const parsedParams = suggestionParamsSchema.safeParse({
    suggestionId: (params.suggestionId ?? "").trim(),
  });
  if (!parsedParams.success) {
    return invalidInput(parsedParams.error.flatten().fieldErrors);
  }
  const { suggestionId } = parsedParams.data;

  const body = await req.json().catch(() => null);
  const parsed = suggestionStatusSchema.safeParse(body);
  if (!parsed.success) {
    return invalidInput(parsed.error.flatten().fieldErrors);
  }
  const { status: nextStatus } = parsed.data;

  const pool = await getPool();
  const conn = await pool.getConnection();

  try {
    await conn.beginTransaction();

    const [rows] = await conn.query<SuggestionStateRow[]>(
      `SELECT id, message, status, user_id
       FROM suggestions
       WHERE id = ?
       FOR UPDATE`,
      [suggestionId],
    );
    const current = rows[0];

    if (!current) {
      await conn.rollback();
      return apiError(404, "NOT_FOUND", "Suggestion not found");
    }

    if (current.status === nextStatus) {
      await conn.commit();
      const unchanged: AdminSuggestionUpdateResponse = {
        ok: true,
        changed: false,
        status: current.status,
        updatedAt: null,
      };
      return noStore(unchanged);
    }

    let submitterEmail: string | null = null;
    if (current.user_id) {
      const [contactRows] = await conn.query<UserContactRow[]>(
        `SELECT email FROM users WHERE id = ? LIMIT 1`,
        [current.user_id],
      );
      submitterEmail = contactRows[0]?.email ?? null;
    }

    const now = getCurrentDateTime();

    await conn.execute(
      `UPDATE suggestions
       SET status = ?, updated_at = ?, updated_by = ?
       WHERE id = ?`,
      [nextStatus, now, adminId, suggestionId],
    );

    await auditLog.log(conn, {
      userId: adminId,
      action: "STATUS_CHANGED",
      entityType: "SUGGESTION",
      entityId: suggestionId,
      description: `Changed suggestion status from ${current.status} to ${nextStatus}. [submitter=${submitterEmail ?? "deleted"}]`,
      metadata: {
        from: current.status,
        to: nextStatus,
        submitterEmail,
        excerpt: excerpt(current.message),
      },
    });

    await conn.commit();

    const payload: AdminSuggestionUpdateResponse = {
      ok: true,
      changed: true,
      status: nextStatus,
      updatedAt: now,
    };
    return noStore(payload);
  } catch (err) {
    await conn.rollback().catch(() => {});
    console.error("[ADMIN SUGGESTIONS - PATCH]", err);
    return apiError(
      500,
      "UPDATE_FAILED",
      "Could not update this suggestion.",
    );
  } finally {
    conn.release();
  }
}

/**
 * Removes a suggestion for good.
 *
 * @async
 * @function DELETE
 * @description Hard-deletes the suggestion in the path behind the admin guard — the only
 *              destructive action this feature has, and the only way spam leaves the inbox.
 *              The customer never learns about it: the submitter has no view of their
 *              submissions at all. The row is read `FOR UPDATE` and deleted inside a
 *              transaction, then one `DELETE` / `SUGGESTION` audit row records who removed it
 *              and whose message it was. The description carries a one-line excerpt, never the
 *              whole message: the audit log is not a second copy of the inbox.
 *
 * @param {NextRequest} _req - Unused
 * @param {SuggestionRouteContext} context - Next.js route context
 * @param {Promise<{ suggestionId: string }>} context.params - The suggestion to delete
 *
 * @returns {Promise<NextResponse>} JSON response with:
 *   - ok: always `true`
 *   - deleted: `{ suggestionId }`
 *
 * @throws {400} Validation failed - the param is shorter than 2 or longer than 100 characters
 * @throws {401} Unauthorized - no session
 * @throws {401} Your session is no longer active. Please sign in again. - revoked session
 * @throws {403} Forbidden - role below admin
 * @throws {403} Account is not active - banned or suspended account
 * @throws {404} Suggestion not found - unknown id, or already deleted
 * @throws {500} Could not delete this suggestion. - a database query failed
 *
 * @description Workflow:
 *   1. Require an admin and read the actor id for the audit entry
 *   2. Validate the route param
 *   3. Open a connection and begin a transaction
 *   4. Read the row `FOR UPDATE`; 404 when it is gone
 *   5. Delete the row and commit
 *   6. Write the `DELETE` / `SUGGESTION` audit row; an audit failure must not undo a delete
 *   7. Release the connection and roll back on any error
 */
export async function DELETE(_req: NextRequest, context: SuggestionRouteContext) {
  const guard = await requireAdmin({
    label: "DELETE /api/admin/suggestions/[suggestionId]",
  });
  if (!guard.ok) return guard.response;

  const adminId = guard.session.user.id ?? null;

  const params = await context.params;
  const parsedParams = suggestionParamsSchema.safeParse({
    suggestionId: (params.suggestionId ?? "").trim(),
  });
  if (!parsedParams.success) {
    return invalidInput(parsedParams.error.flatten().fieldErrors);
  }
  const { suggestionId } = parsedParams.data;

  const pool = await getPool();
  const conn = await pool.getConnection();

  try {
    await conn.beginTransaction();

    const [rows] = await conn.query<SuggestionStateRow[]>(
      `SELECT id, message, status, user_id
       FROM suggestions
       WHERE id = ?
       FOR UPDATE`,
      [suggestionId],
    );
    const current = rows[0];

    if (!current) {
      await conn.rollback();
      return apiError(404, "NOT_FOUND", "Suggestion not found");
    }

    let submitterEmail: string | null = null;
    if (current.user_id) {
      const [contactRows] = await conn.query<UserContactRow[]>(
        `SELECT email FROM users WHERE id = ? LIMIT 1`,
        [current.user_id],
      );
      submitterEmail = contactRows[0]?.email ?? null;
    }

    await conn.execute(`DELETE FROM suggestions WHERE id = ?`, [suggestionId]);
    await conn.commit();

    try {
      await auditLog.log(pool, {
        userId: adminId,
        action: "DELETE",
        entityType: "SUGGESTION",
        entityId: suggestionId,
      description: `Suggestion deleted. [submitter=${submitterEmail ?? "deleted"}, was=${current.status}]`,
        metadata: {
          submitterEmail,
          wasStatus: current.status,
          excerpt: excerpt(current.message),
        },
      });
    } catch {
      /* The row is already gone; an audit failure must not fail the request. */
    }

    const payload: AdminSuggestionDeleteResponse = {
      ok: true,
      deleted: { suggestionId },
    };
    return noStore(payload);
  } catch (err) {
    await conn.rollback().catch(() => {});
    console.error("[ADMIN SUGGESTIONS - DELETE]", err);
    return apiError(
      500,
      "DELETE_FAILED",
      "Could not delete this suggestion.",
    );
  } finally {
    conn.release();
  }
}
