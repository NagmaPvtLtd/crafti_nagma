import { NextRequest } from "next/server";

import { getPool } from "../../../../lib/Database/main.db";
import { notificationService } from "../../../../services/Notification.service";
import { apiError, invalidInput, noStore } from "../../../../utils/Api/apiResponse.util";
import { requireAuth } from "../../../../utils/Auth/Auth.requireRole.util";

/**
 * Lists the signed-in user's latest notifications and unread count.
 *
 * @async
 * @function GET
 * @description Behind `requireAuth()`. Every authenticated user (customer or
 *              staff) reads only their own rows, newest first.
 *
 * @returns {Promise<NextResponse>} `no-store` JSON response with `{ ok: true,
 *          unreadCount, notifications }`
 *
 * @throws {401} Unauthorized - No session, inactive account, or no session id
 * @throws {500} `SERVER_ERROR` - Database failure while reading notifications
 *
 * @description Workflow:
 *   1. Run `requireAuth()` and read the trusted user id
 *   2. Initialize the database pool
 *   3. Call `notificationService.listForUser(pool, userId)` for the latest 30 rows
 *      and the unread count
 *   4. Return 200 `no-store` with `{ ok: true, notifications, unreadCount }`
 *   5. Answer 500 `SERVER_ERROR` when the read throws
 */
export async function GET() {
  const guard = await requireAuth({
    label: "GET /api/user/notifications",
  });
  if (!guard.ok) return guard.response;

  const userId = (guard.session.user.id ?? "").trim();
  if (!userId) {
    return apiError(401, "UNAUTHORIZED", "Sign in to see your notifications");
  }

  try {
    const pool = await getPool();
    const { notifications, unreadCount } = await notificationService.listForUser(
      pool,
      userId,
    );

    return noStore({ ok: true, notifications, unreadCount });
  } catch (err) {
    console.error("[USER NOTIFICATIONS - GET]", err);
    return apiError(500, "SERVER_ERROR", "Could not load your notifications");
  }
}

/**
 * Marks one notification read, or every unread notification read.
 *
 * @async
 * @function PATCH
 * @description Behind `requireAuth()`. Send `{ all: true }` to mark every
 *              unread row of the signed-in user read, or `{ id }` to mark one
 *              row read. Only rows owned by the session user are touched.
 *
 * @body {string} [id] - Notification id to mark read
 * @body {boolean} [all] - `true` marks every unread row read
 *
 * @returns {Promise<NextResponse>} `no-store` JSON response with `{ ok: true,
 *          unreadCount }`
 *
 * @throws {400} Validation failed - Neither `all: true` nor a valid `id`
 * @throws {401} Unauthorized - No session, inactive account, or no session id
 * @throws {500} `SERVER_ERROR` - Database failure while updating notifications
 *
 * @description Workflow:
 *   1. Run `requireAuth()` and read the trusted user id
 *   2. Parse the JSON body: `all: true` or an `id` of 10–40 characters
 *   3. Initialize the database pool
 *   4. Call `markAllRead()` or `markRead()` for the signed-in user only
 *   5. Read the new unread count with `getUnreadCount()`
 *   6. Return 200 `no-store` with `{ ok: true, unreadCount }`
 *   7. Answer 500 `SERVER_ERROR` when the update throws
 */
export async function PATCH(req: NextRequest) {
  const guard = await requireAuth({
    label: "PATCH /api/user/notifications",
  });
  if (!guard.ok) return guard.response;

  const userId = (guard.session.user.id ?? "").trim();
  if (!userId) {
    return apiError(401, "UNAUTHORIZED", "Sign in to update your notifications");
  }

  const body = await req.json().catch(() => null);
  const markAll = (body as { all?: unknown } | null)?.all === true;
  const rawId = (body as { id?: unknown } | null)?.id;
  const notificationId = typeof rawId === "string" ? rawId.trim() : "";

  if (!markAll && (notificationId.length < 10 || notificationId.length > 40)) {
    return invalidInput({
      id: ["Send a valid notification id, or `all: true`"],
    });
  }

  try {
    const pool = await getPool();

    if (markAll) {
      await notificationService.markAllRead(pool, userId);
    } else {
      await notificationService.markRead(pool, userId, notificationId);
    }

    const unreadCount = await notificationService.getUnreadCount(pool, userId);
    return noStore({ ok: true, unreadCount });
  } catch (err) {
    console.error("[USER NOTIFICATIONS - PATCH]", err);
    return apiError(500, "SERVER_ERROR", "Could not update your notifications");
  }
}
