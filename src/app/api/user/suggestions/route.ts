import { NextRequest } from "next/server";
import type { RowDataPacket } from "mysql2/promise";

import { getPool } from "../../../../lib/Database/main.db";
import { auditLog } from "../../../../services/AuditLog.service";
import { requireOnlyRole } from "../../../../utils/Auth/Auth.requireRole.util";
import {
  apiError,
  invalidInput,
  noStore,
} from "../../../../utils/Api/apiResponse.util";
import { suggestionCreateSchema } from "../../../../utils/zod/suggestion/suggestion.zod";
import {
  formatSqlDateTime,
  getCurrentDateTime,
} from "../../../../utils/ValueFetcher/getDateTime.util";
import { generateULID } from "../../../../utils/generateULID.util";

interface CountRow extends RowDataPacket {
  total: number | string;
}

/** How many messages one account may send in a rolling day. */
const DAILY_LIMIT = 10;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Stores one suggestion from the signed-in customer.
 *
 * @async
 * @function POST
 * @description Writes a single `suggestions` row for the session's user and answers with a
 *              thank-you contract: `ok` and the stored `createdAt`, never the row id. The
 *              author is taken from the session — the body cannot name one — and `status` is
 *              left to the column default, so the database stays the single source of “a new
 *              message is pending”. A rolling 24-hour cap keeps one account from filling the
 *              inbox; `created_at` is compared against the same UTC clock the row is written
 *              with. After the insert, an audit row (`CREATE` / `SUGGESTION`) records who
 *              sent what — actor `userId`, entity the suggestion id, and a short excerpt of
 *              the message — in its own try/catch, so an audit failure never breaks the
 *              response (the same “audit must never break the response” rule as the other
 *              customer writes).
 *
 * @param {NextRequest} req - The incoming HTTP request with a JSON body
 *
 * @body {string} message - The suggestion text, trimmed, 10-2000 characters
 *
 * @returns {Promise<NextResponse>} JSON response with:
 *   - ok: always `true`
 *   - createdAt: UTC timestamp the row was stored with
 *
 * @throws {400} Validation failed - `message` missing, shorter than 10 characters, longer than
 *                2000, or the body carries a field that is not allowed
 * @throws {401} Unauthorized - no session, or a session without a user id
 * @throws {401} Your session is no longer active. Please sign in again. - revoked session
 * @throws {403} Account is not active - banned or suspended account
 * @throws {403} Forbidden - a manager, admin or super_admin cannot send a suggestion (customer only); the body explains why
 * @throws {429} DAILY_LIMIT - ten suggestions were already sent in the last 24 hours
 * @throws {500} SUGGESTION_FAILED - a database query failed
 *
 * @description Workflow:
 *   1. Require a signed-in user with ONLY the `customer` role and read the trusted user id (staff cannot send a suggestion)
 *   2. Parse the body with `suggestionCreateSchema` and reject anything else
 *   3. Count the rows this account stored in the last 24 hours and answer 429 at the cap
 *   4. Insert one `pending` row with a prefixed ULID and the current UTC timestamp
 *   5. Write the audit row (`CREATE` / `SUGGESTION`, excerpt in metadata), swallowing
 *      any audit failure so the response still succeeds
 *   6. Return 201 with `ok` and `createdAt`
 *
 * @note There is deliberately **no GET on this path.** A read route is the first half of a
 *       “my submissions” screen, and this feature has none: the submitter has no relationship
 *       with the row after sending it. Do not add one without a product decision.
 */
export async function POST(req: NextRequest) {
  const guard = await requireOnlyRole(["customer"], {
    label: "POST /api/user/suggestions",
    forbiddenMessage:
      "Only customer accounts can send a suggestion. Manager, admin and super admin accounts cannot send suggestions.",
  });
  if (!guard.ok) return guard.response;

  const userId = (guard.session.user.id ?? "").trim();
  if (!userId) {
    return apiError(401, "UNAUTHORIZED", "Sign in to send a suggestion");
  }

  const body = await req.json().catch(() => null);
  const parsed = suggestionCreateSchema.safeParse(body);
  if (!parsed.success) {
    return invalidInput(parsed.error.flatten().fieldErrors);
  }

  const { message } = parsed.data;

  try {
    const p = await getPool();

    /* A rolling window, not a calendar day: the cap cannot be doubled by
       sending once at 23:59 and again at 00:01. */
    const since = formatSqlDateTime(new Date(Date.now() - DAY_MS));
    const [countRows] = await p.query<CountRow[]>(
      `SELECT COUNT(*) AS total
       FROM suggestions
       WHERE user_id = ? AND created_at >= ?`,
      [userId, since],
    );

    if (Number(countRows[0]?.total ?? 0) >= DAILY_LIMIT) {
      return apiError(
        429,
        "DAILY_LIMIT",
        "You have sent quite a few suggestions today. Please try again tomorrow.",
      );
    }

    const id = generateULID("sug");
    const now = getCurrentDateTime();

    /* `status` is omitted on purpose: the column default decides, so there is
       exactly one place that says a new suggestion is pending. */
    await p.execute(
      `INSERT INTO suggestions (id, user_id, message, created_at)
       VALUES (?, ?, ?, ?)`,
      [id, userId, message, now],
    );

    /* Audit (never fatal): who sent this suggestion, with a short excerpt of
       the text. The full message lives on the `suggestions` row itself. */
    try {
      const excerpt =
        message.length > 200 ? `${message.slice(0, 200)}…` : message;
      await auditLog.log(p, {
        userId,
        action: "CREATE",
        entityType: "SUGGESTION",
        entityId: id,
        description: `Suggestion sent. [id=${id}, length=${message.length}]`,
        metadata: {
          excerpt,
          length: message.length,
        },
      });
    } catch {
      /* audit must never break the response */
    }

    return noStore({ ok: true, createdAt: now }, { status: 201 });
  } catch (err) {
    console.error("[USER SUGGESTIONS - POST]", err);
    return apiError(
      500,
      "SUGGESTION_FAILED",
      "Could not send your suggestion. Please try again.",
    );
  }
}
