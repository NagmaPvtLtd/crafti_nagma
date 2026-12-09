import { NextRequest, NextResponse } from "next/server";
import type { RowDataPacket } from "mysql2/promise";

import { getPool } from "../../../../lib/Database/main.db";
import { requireAdmin } from "../../../../utils/Auth/Auth.requireRole.util";
import { invalidInput, noStore } from "../../../../utils/Api/apiResponse.util";
import { suggestionListQuerySchema } from "../../../../utils/zod/suggestion/suggestion.zod";
import type {
  AdminSuggestion,
  AdminSuggestionsListResponse,
  SuggestionStatus,
} from "../../../../types/Suggestion/suggestion.types";

/* -------------------------------------------------------------------------- */
/* Row shapes                                                                 */
/* -------------------------------------------------------------------------- */

interface SuggestionListRow extends RowDataPacket {
  id: string;
  message: string;
  status: SuggestionStatus;
  created_at: string;
  updated_at: string | null;
  submitter_id: string;
  submitter_name: string;
  submitter_email: string;
  submitter_phone: string | null;
  submitter_image: string | null;
}

interface CountRow extends RowDataPacket {
  total: number | string;
}

interface StatusCountRow extends RowDataPacket {
  status: SuggestionStatus;
  total: number | string;
}

/**
 * Display name for the sender: the stored `full_name` when it has one, then
 * the two name halves, then the email. `NULLIF(..., '')` matters because
 * `CONCAT_WS` returns an empty string (not `NULL`) when both halves are null,
 * and an email is always a better answer than a blank line.
 */
const USER_NAME_EXPR =
  "COALESCE(NULLIF(u.full_name, ''), NULLIF(TRIM(CONCAT_WS(' ', u.first_name, u.last_name)), ''), u.email)";

/**
 * Lists the suggestions inbox.
 *
 * @async
 * @function GET
 * @description Reads `suggestions` newest first and joins each row to the account that sent it,
 *              so the admin sees a name, a picture, an email and a phone without anything being
 *              copied onto the suggestion. The join is an `INNER JOIN` because `user_id` is
 *              required and the foreign key cascades: a suggestion never outlives its account.
 *              `search` matches the message,
 *              the display name, the email and the phone; `status` narrows to one of the four
 *              states. `counts` are computed over the whole table, deliberately ignoring both
 *              filters, so the chips keep their numbers while the list is filtered. Read-only:
 *              no writes, no transaction.
 *
 * @param {NextRequest} req - The incoming HTTP request with query parameters
 *
 * @query {string} [search] - Matches message, name, email or phone (max 100 chars, default: "")
 * @query {string} [status] - `pending`, `considered`, `approved` or `completed` (default: all)
 * @query {number} [page] - Page to return (1-10000, default: 1)
 * @query {number} [limit] - Rows per page (1-50, default: 20)
 *
 * @returns {Promise<NextResponse>} JSON response with:
 *   - ok: always `true`
 *   - generatedAt: server timestamp of the response
 *   - query: the `search`, `status`, `page` and `limit` actually applied
 *   - pagination: `page`, `limit`, `total` and `totalPages`
 *   - counts: `all`, `pending`, `considered`, `approved`, `completed` over the whole table
 *   - suggestions: one entry per row with `id`, `message`, `status`, `createdAt`, `updatedAt`
 *     and a `submitter` (`id`, `name`, `email`, `phone`, `image`) — always present
 *
 * @throws {400} Validation failed - `page`/`limit` out of range, unknown `status`, or `search`
 *                longer than 100 characters
 * @throws {401} Unauthorized - no session
 * @throws {401} Your session is no longer active. Please sign in again. - revoked session
 * @throws {403} Forbidden - role below admin
 * @throws {403} Account is not active - banned or suspended account
 * @throws {500} Could not load the suggestions - a database query failed
 *
 * @description Workflow:
 *   1. Require an admin and return the guard response when it fails
 *   2. Read `search`, `status`, `page` and `limit`, treating blanks as absent
 *   3. Validate with `suggestionListQuerySchema`
 *   4. Initialize the database pool
 *   5. Count the matching rows and load the page slice A-Z… newest first
 *   6. Count the whole table per status for the chips
 *   7. Map each row to `AdminSuggestion` and return 200 `no-store`
 */
export async function GET(req: NextRequest) {
  const guard = await requireAdmin({ label: "GET /api/admin/suggestions" });
  if (!guard.ok) return guard.response;

  const url = new URL(req.url);
  const statusRaw = (url.searchParams.get("status") ?? "").trim();
  const pageRaw = (url.searchParams.get("page") ?? "").trim();
  const limitRaw = (url.searchParams.get("limit") ?? "").trim();

  /* Blank query values are treated as “not sent”, so `?status=` or `?page=`
     falls back to the defaults instead of failing validation. */
  const parsed = suggestionListQuerySchema.safeParse({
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
    const like = `%${search}%`;
    where.push(
      `(s.message LIKE ? OR ${USER_NAME_EXPR} LIKE ? OR u.email LIKE ? OR u.phone LIKE ?)`,
    );
    params.push(like, like, like, like);
  }
  if (status) {
    where.push("s.status = ?");
    params.push(status);
  }

  const whereSql = where.length > 0 ? `WHERE ${where.join(" AND ")}` : "";

  try {
    const p = await getPool();

    const [countRows] = await p.query<CountRow[]>(
      `SELECT COUNT(*) AS total
       FROM suggestions s
       INNER JOIN users u ON u.id = s.user_id
       ${whereSql}`,
      params,
    );
    const total = Number(countRows[0]?.total ?? 0);

    const [rows] = await p.query<SuggestionListRow[]>(
      `SELECT
         s.id,
         s.message,
         s.status,
         s.created_at,
         s.updated_at,
         u.id                    AS submitter_id,
         ${USER_NAME_EXPR}       AS submitter_name,
         u.email                 AS submitter_email,
         u.phone                 AS submitter_phone,
         u.google_profile_picture AS submitter_image
       FROM suggestions s
       INNER JOIN users u ON u.id = s.user_id
       ${whereSql}
       ORDER BY s.created_at DESC, s.id DESC
       LIMIT ? OFFSET ?`,
      [...params, limit, offset],
    );

    const [statusRows] = await p.query<StatusCountRow[]>(
      `SELECT status, COUNT(*) AS total FROM suggestions GROUP BY status`,
    );

    const counts: AdminSuggestionsListResponse["counts"] = {
      all: 0,
      pending: 0,
      considered: 0,
      approved: 0,
      completed: 0,
    };
    for (const row of statusRows) {
      const rowTotal = Number(row.total ?? 0);
      counts[row.status] = rowTotal;
      counts.all += rowTotal;
    }

    const suggestions: AdminSuggestion[] = rows.map((row) => ({
      id: row.id,
      message: row.message,
      status: row.status,
      submitter: {
        id: row.submitter_id,
        name: row.submitter_name,
        email: row.submitter_email,
        phone: row.submitter_phone,
        image: row.submitter_image,
      },
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    }));

    const payload: AdminSuggestionsListResponse = {
      ok: true,
      generatedAt: new Date().toISOString(),
      query: { search, status: status ?? null, page, limit },
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
      counts,
      suggestions,
    };

    return noStore(payload);
  } catch (err) {
    console.error("[ADMIN SUGGESTIONS - GET]", err);
    return NextResponse.json(
      { error: "Could not load the suggestions" },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }
}
