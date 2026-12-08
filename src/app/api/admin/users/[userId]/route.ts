import { NextRequest, NextResponse } from "next/server";
import type { RowDataPacket } from "mysql2/promise";

import { getPool } from "../../../../../lib/Database/main.db";
import { requireAdmin } from "../../../../../utils/Auth/Auth.requireRole.util";
import { auditLog } from "../../../../../services/AuditLog.service";
import { getCurrentDateTime } from "../../../../../utils/ValueFetcher/getDateTime.util";
import { invalidInput } from "../../../../../utils/Api/apiResponse.util";
import { userUpdateSchema } from "../../../../../utils/zod/admin/userManager.zod";
import type {
  UserRole,
  UserStatus,
} from "../../../../../types/User/UserRow.types";

interface TargetRow extends RowDataPacket {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  status: UserStatus;
}

interface CountRow extends RowDataPacket {
  total: number;
}

const USER_NAME_EXPR =
  "COALESCE(u.full_name, CONCAT_WS(' ', u.first_name, u.last_name), u.email)";

/** The one status that does not revoke the account's device sessions. */
const ACTIVE_STATUS: UserStatus = "active";

/**
 * Changes the role and/or status of the given user, which is how staff access is
 * granted, removed, or suspended.
 *
 * @async
 * @function PATCH
 * @description Replaces `users.role` and/or `users.status` for the `userId` in the path behind
 *              the admin guard. A user cannot change their own role or status. Only a super
 *              admin may touch an existing admin or super admin, and only a super admin may
 *              promote someone to super admin. The last remaining super admin cannot be
 *              demoted, and the last active super admin cannot be suspended or banned. A
 *              role change deletes the target's `user_sessions` rows and a status change
 *              away from `active` does the same, so a demotion or a ban takes effect
 *              immediately instead of waiting for the token to expire. Both also bump
 *              `users.role_version`, so the stale claims cannot be rebuilt from the token.
 *              Writes `updated_at` with `getCurrentDateTime` and records a `ROLE_CHANGED`
 *              and/or `STATUS_CHANGED` entry in `audit_logs`.
 *
 * @param {NextRequest} req - The incoming HTTP request with a JSON body
 * @param {Object} context - Next.js route context
 * @param {Promise<{ userId: string }>} context.params - Route parameters (`(await context.params).userId`)
 *
 * @body {string} [role] - New role; one of `customer`, `manager`, `admin`, `super_admin`
 * @body {string} [status] - New status; one of `active`, `inactive`, `banned`
 *
 * @returns {Promise<NextResponse>} JSON response with:
 *   - ok: `true`
 *   - message: human-readable result ("Role updated", "Status updated",
 *              "Role and status updated" or "No changes")
 *   - user: `id`, `name`, `email`, `role` and `status` after the change
 *
 * @throws {400} Validation failed - body is not JSON, neither `role` nor `status` is sent,
 *               a value is outside its enum, or `userId` is not 10-40 characters
 * @throws {401} Unauthorized - No session
 * @throws {403} Forbidden - Caller below admin, or a non super admin touching an admin-level account
 * @throws {404} User not found
 * @throws {409} Self role or status change, demoting the last super admin, or suspending the
 *               last active super admin
 * @throws {500} Database failure while reading or updating `users`
 *
 * @description Workflow:
 *   1. Initialize the admin guard (session, active status, role rank)
 *   2. Read and trim `userId`; reject anything outside 10-40 characters
 *   3. Parse the JSON body and validate it with `userUpdateSchema`
 *   4. Initialize the database pool
 *   5. Load the target row (`id`, name, email, `role`, `status`); 404 when missing
 *   6. Return early with "No changes" when both values already match
 *   7. Refuse a change to the caller's own role or status with 409
 *   8. Refuse a non super admin changing an admin or super admin with 403
 *   9. Refuse a non super admin promoting anyone to super admin with 403
 *   10. Count super admins and refuse demoting the last one with 409
 *   11. Count active super admins and refuse suspending or banning the last one with 409
 *   12. Update `users.role` and `role_version`, delete the target's `user_sessions` rows,
 *       and write a `ROLE_CHANGED` audit entry when the role changed
 *   13. Update `users.status` and `role_version`, delete the target's `user_sessions` rows
 *       when the new status is not `active`, and write a `STATUS_CHANGED` audit entry
 *   14. Return 200 response with the updated user
 */
export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ userId: string }> },
) {
  const guard = await requireAdmin({ label: "PATCH /api/admin/users/[userId]" });
  if (!guard.ok) return guard.response;

  const { userId: rawUserId } = await context.params;
  const userId = rawUserId.trim();

  if (userId.length < 10 || userId.length > 40) {
    return invalidInput({ userId: ["A valid user id is required"] });
  }

  const body = await req.json().catch(() => null);
  const parsed = userUpdateSchema.safeParse(body);
  if (!parsed.success) {
    return invalidInput({
      role: ["Send a valid role, a valid status, or both"],
    });
  }
  const { role: nextRole, status: nextStatus } = parsed.data;

  const actorId = guard.session.user.id ?? null;
  const actorRole = (guard.session.user.role ?? "admin") as UserRole;

  try {
    const p = await getPool();

    const [rows] = await p.query<TargetRow[]>(
      `SELECT u.id, ${USER_NAME_EXPR} AS name, u.email, u.role, u.status
       FROM users u
       WHERE u.id = ?
       LIMIT 1`,
      [userId],
    );
    const target = rows[0];

    if (!target) {
      return NextResponse.json({ error: "User not found" }, { status: 404 });
    }

    const roleChanged = nextRole !== undefined && nextRole !== target.role;
    const statusChanged = nextStatus !== undefined && nextStatus !== target.status;

    if (!roleChanged && !statusChanged) {
      return NextResponse.json(
        {
          ok: true,
          message: "No changes",
          user: {
            id: target.id,
            name: target.name,
            email: target.email,
            role: target.role,
            status: target.status,
          },
        },
        { headers: { "Cache-Control": "no-store" } },
      );
    }

    if (roleChanged && actorId === userId) {
      return NextResponse.json(
        { error: "You cannot change your own role" },
        { status: 409 },
      );
    }

    if (statusChanged && actorId === userId) {
      return NextResponse.json(
        { error: "You cannot change your own status" },
        { status: 409 },
      );
    }

    const isSuperAdmin = actorRole === "super_admin";
    const targetIsAdminLevel =
      target.role === "admin" || target.role === "super_admin";

    if (!isSuperAdmin && targetIsAdminLevel) {
      return NextResponse.json(
        {
          error: roleChanged
            ? "Only a super admin can change an admin-level role"
            : "Only a super admin can change an admin-level status",
        },
        { status: 403 },
      );
    }

    if (roleChanged && !isSuperAdmin && nextRole === "super_admin") {
      return NextResponse.json(
        { error: "Only a super admin can assign that role" },
        { status: 403 },
      );
    }

    if (target.role === "super_admin") {
      if (roleChanged && nextRole !== "super_admin") {
        const [countRows] = await p.query<CountRow[]>(
          `SELECT COUNT(*) AS total FROM users WHERE role = 'super_admin'`,
        );
        if (Number(countRows[0]?.total ?? 0) <= 1) {
          return NextResponse.json(
            { error: "At least one super admin must remain" },
            { status: 409 },
          );
        }
      }

      /* Suspending or banning the only active super admin would lock every
         admin-level action out of the storefront. */
      if (statusChanged && nextStatus !== ACTIVE_STATUS) {
        const [activeRows] = await p.query<CountRow[]>(
          `SELECT COUNT(*) AS total
           FROM users
           WHERE role = 'super_admin' AND status = 'active'`,
        );
        if (Number(activeRows[0]?.total ?? 0) <= 1) {
          return NextResponse.json(
            { error: "At least one active super admin must remain" },
            { status: 409 },
          );
        }
      }
    }

    const now = getCurrentDateTime();

    if (roleChanged) {
      /* The version bump rides in the same statement as the role write, so no
         window exists where the new role is stored under the old version. */
      await p.execute(
        `UPDATE users SET role = ?, role_version = role_version + 1, updated_at = ? WHERE id = ?`,
        [nextRole, now, userId],
      );

      /* A role change invalidates every token minted with the old role.
         requireRole re-checks this table on each guarded request, so dropping
         the rows forces a fresh sign-in instead of a six-month grace period. */
      await p.execute(`DELETE FROM user_sessions WHERE user_id = ?`, [userId]);

      await auditLog.log(p, {
        userId: actorId,
        action: "ROLE_CHANGED",
        entityType: "USER",
        entityId: userId,
        description: `Changed role of ${target.email} from ${target.role} to ${nextRole}`,
        metadata: {
          from: target.role,
          to: nextRole,
          email: target.email,
          sessionsRevoked: true,
        },
      });
    }

    if (statusChanged) {
      await p.execute(
        `UPDATE users SET status = ?, role_version = role_version + 1, updated_at = ? WHERE id = ?`,
        [nextStatus, now, userId],
      );

      /*
       * `user_sessions` is what `requireRole` and the proxy validate, so dropping
       * the rows revokes every device token for this account at once. Without it
       * a banned user would stay signed in until the token expired.
       */
      if (nextStatus !== ACTIVE_STATUS) {
        await p.execute(`DELETE FROM user_sessions WHERE user_id = ?`, [userId]);
      }

      await auditLog.log(p, {
        userId: actorId,
        action: "STATUS_CHANGED",
        entityType: "USER",
        entityId: userId,
        description: `Changed status of ${target.email} from ${target.status} to ${nextStatus}`,
        metadata: {
          from: target.status,
          to: nextStatus,
          email: target.email,
          sessionsRevoked: nextStatus !== ACTIVE_STATUS,
        },
      });
    }

    const message =
      roleChanged && statusChanged
        ? "Role and status updated"
        : roleChanged
          ? "Role updated"
          : "Status updated";

    return NextResponse.json(
      {
        ok: true,
        message,
        user: {
          id: target.id,
          name: target.name,
          email: target.email,
          role: roleChanged ? nextRole : target.role,
          status: statusChanged ? nextStatus : target.status,
        },
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (err) {
    console.error("[PATCH /api/admin/users/[userId]] failed:", err);
    return NextResponse.json(
      { error: "Could not update the user" },
      { status: 500 },
    );
  }
}
