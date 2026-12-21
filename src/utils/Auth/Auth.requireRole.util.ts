/**
 * ═════════════════════════════════════════════════════════════════════
 *  requireRole — centralised auth guard for API routes
 * ═════════════════════════════════════════════════════════════════════
 *
 * ROLES (ranked, higher wins)
 * ───────────────────────────
 *   super_admin (40)  >  admin (30)  >  manager (20)  >  customer (10)
 *
 * USAGE
 * ─────
 *   const guard = await requireRole(["admin"]);
 *   if (!guard.ok) return guard.response;
 *   const { id, role } = guard.session.user;   // typed + trusted
 *
 *   // Shorthand wrappers (same options object):
 *   requireSuperAdmin()   →  rank >= super_admin
 *   requireAdmin()        →  rank >= admin
 *   requireManager()      →  rank >= manager
 *   requireAuth()         →  any active logged-in user
 *
 * // Reverse check — EXACTLY one of these roles, never a higher one:
 * requireOnlyRole(["customer"]) → role === customer
 * (a manager, admin or super_admin is refused)
 *
 * OPTIONS
 * ───────
 *   label             string   Override the auto-derived route label
 *                              (only needed when you want something
 *                              different from the file path).
 *
 *   allowHigherRoles  boolean  Default true. Set false to require an
 *                              EXACT role match (no hierarchy).
 *
 * forbiddenMessage string Optional body of the 403 when the role
 * check fails (default "Forbidden").
 * Use it on customer-facing actions so the error
 * explains why the action was refused.
 *
 * DECISION FLOW (in order)
 * ────────────────────────
 *   1. allowed[] is empty                          → 500
 *   2. getServerSession() throws                   → 500
 *   3. No session                                  → 401
 *   4. session.user.status !== "active"            → 403
 *   5. session.user.role is missing                → 403
 *   6. Role rank < min required rank               → 403
 *   7. Token's user_sessions row is missing         → 401
 *   8. Row is past its idle or absolute window      → 401 (row deleted)
 *   9. Success                                     → { ok: true, session }
 *
 * LOGS
 * ────
 *   Every line is prefixed with [AUTH] for easy filtering, and only a
 *   refused request is logged at the request level: the per-request
 *   "checking" and "allowed" lines are DEBUG_AUTH-only, so production
 *   logs carry denials (the thing worth alerting on) and nothing else.
 *   The route label is auto-derived from the caller's file path
 *   (e.g. "app/api/admin/settings/route.ts") unless you pass
 *   `label` explicitly.
 *
 *   The account is identified as `id=… email=<hash>`, never by the raw
 *   address, so log files stay free of personal data. Allowed requests
 *   are already recorded by the audit log, which is the place a support
 *   engineer looks when they need the address.
 *
 * ═════════════════════════════════════════════════════════════════════
 */

import { createHash } from "node:crypto";
import { getServerSession } from "next-auth";
import type { Session } from "next-auth";
import { NextResponse } from "next/server";

import type { RowDataPacket } from "mysql2";

import type { UserRole } from "../../types/User/UserRow.types";
import { authOptions } from "../../app/api/auth/[...nextauth]/route";
import { getPool } from "../../lib/Database/main.db";
import { getCurrentDateTime } from "../ValueFetcher/getDateTime.util";
import {
  SESSION_ABSOLUTE_SECONDS,
  SESSION_IDLE_SECONDS,
  SESSION_TOUCH_SECONDS,
  sessionCutoff,
} from "./Auth.sessionPolicy.util";

/* ------------------------------------------------------------------ */
/*  Logging                                                            */
/* ------------------------------------------------------------------ */

/* Set `DEBUG_AUTH=1` (or `true`) to also log every request that passes.
   Left unset, only refusals reach stdout. */
const DEBUG_AUTH = ["1", "true", "yes", "on"].includes(
  (process.env.DEBUG_AUTH ?? "").trim().toLowerCase(),
);

/**
 * @brief Names the caller in a log line without writing their email to disk.
 *
 * @function describeEmail
 * @description A truncated SHA-256 of the lower-cased address is stable enough to
 *              correlate several refusals from the same account in a log search,
 *              and opaque enough that the log is not a list of customer emails.
 *
 * @param {string | null | undefined} email - Address from the session
 *
 * @returns {string} `email=<10 hex chars>`, or `email=unknown` when absent
 */
function describeEmail(email: string | null | undefined): string {
  if (!email) return "email=unknown";

  const hash = createHash("sha256")
    .update(email.trim().toLowerCase())
    .digest("hex")
    .slice(0, 10);

  return `email=${hash}`;
}

/* ------------------------------------------------------------------ */
/*  Role hierarchy                                                     */
/* ------------------------------------------------------------------ */

export const ROLE_RANK: Record<UserRole, number> = {
  super_admin: 40,
  admin: 30,
  manager: 20,
  customer: 10,
};

/** True when `role` is the same as or above `minimum` in the role hierarchy. */
export function hasRoleAtLeast(role: UserRole, minimum: UserRole): boolean {
  return (ROLE_RANK[role] ?? 0) >= (ROLE_RANK[minimum] ?? 0);
}

/* ------------------------------------------------------------------ */
/*  Types                                                              */
/* ------------------------------------------------------------------ */

/**
 * The session row reduced to what the guard asks of it: three answers from
 * MySQL, so the comparison happens where the timestamps live.
 */
interface SessionAgeRow extends RowDataPacket {
  session_id: string;
  absolute_expired: number | string;
  idle_expired: number | string;
  touch_due: number | string;
}

type GuardOk = { ok: true; session: Session };
type GuardFail = { ok: false; response: NextResponse };
export type GuardResult = GuardOk | GuardFail;

export interface GuardOptions {
  label?: string;
  allowHigherRoles?: boolean;
  /** Optional human-readable body of the 403 when the role check fails. */
  forbiddenMessage?: string;
}

/* ------------------------------------------------------------------ */
/*  Internal utilities                                                 */
/* ------------------------------------------------------------------ */

/**
 * Walks the stack trace and returns something like:
 *   "app/api/admin/settings/route.ts"
 *
 * Falls back to "unknown-route" only if the path can't be parsed —
 * which shouldn't happen inside a normal Next.js Route Handler.
 */
function deriveRouteLabel(): string {
  const stack = new Error().stack;
  if (!stack) return "unknown-route";

  const lines = stack.split("\n");

  for (const line of lines) {
    // Skip frames inside this guard file itself.
    if (line.includes("requireRole.util")) continue;

    // Match "app/..." or "src/app/..." up to a source extension.
    const match = line.match(
      /[/\\](?:src[/\\])?(app[/\\][^:)]+?\.(?:ts|tsx|js|jsx))/,
    );
    if (match?.[1]) return match[1].replace(/\\/g, "/");
  }

  return "unknown-route";
}

/* ------------------------------------------------------------------ */
/*  Guard                                                              */
/* ------------------------------------------------------------------ */

export async function requireRole(
  allowed: UserRole[],
  options: GuardOptions = {},
): Promise<GuardResult> {
  const {
    label = deriveRouteLabel(),
    allowHigherRoles = true,
    forbiddenMessage,
  } = options;

  /* ---- 0. sanity check the caller -------------------------------- */
  if (!Array.isArray(allowed) || allowed.length === 0) {
    console.error(
      `[AUTH - CONFIG] ✕ ${label} — requireRole called with empty role list`,
    );
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Server misconfiguration" },
        { status: 500 },
      ),
    };
  }

  if (DEBUG_AUTH) {
    console.log(
      `[AUTH - CHECKING] ➤ ${label} — required: ${allowed.join(", ")}`,
    );
  }

  /* ---- 1. read the session -------------------------------------- */
  let session: Session | null = null;
  try {
    session = await getServerSession(authOptions);
  } catch (err) {
    console.error(`[AUTH - FAILED] ✕ ${label} — getServerSession threw :`, err);
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Auth service unavailable" },
        { status: 500 },
      ),
    };
  }

  /* ---- 2. no session → 401 -------------------------------------- */
  if (!session?.user) {
    console.warn(`[AUTH - DENY] ✕ ${label} — no session`);
    return {
      ok: false,
      response: NextResponse.json({ error: "Unauthorized" }, { status: 401 }),
    };
  }

  const { id, email, role, status } = session.user;
  const who = `id=${id} ${describeEmail(email)} role=${role} status=${status}`;

  /* ---- 3. inactive / banned → 403 ------------------------------- */
  if (status !== "active") {
    console.warn(`[AUTH - DENY] ✕ ${label} — account not active | ${who}`);
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Account is not active" },
        { status: 403 },
      ),
    };
  }

  /* ---- 4. no role assigned → 403 -------------------------------- */
  if (!role) {
    console.warn(`[AUTH - DENY] ✕ ${label} — user has no role | ${who}`);
    return {
      ok: false,
      response: NextResponse.json({ error: "Forbidden" }, { status: 403 }),
    };
  }

  /* ---- 5. role check -------------------------------------------- */
  const allowedSet = new Set<UserRole>(allowed);

  let passes: boolean;
  if (allowHigherRoles) {
    const minRank = Math.min(...allowed.map((r) => ROLE_RANK[r] ?? 0));
    const userRank = ROLE_RANK[role] ?? 0;
    passes = userRank >= minRank;
  } else {
    passes = allowedSet.has(role);
  }

  if (!passes) {
    console.warn(
      `[AUTH - DENY] ✕ ${label} — insufficient role | ${who} | required=${allowed.join(", ")} allowHigherRoles=${allowHigherRoles}`,
    );
    return {
      ok: false,
      response: NextResponse.json(
        { error: forbiddenMessage ?? "Forbidden" },
        { status: 403 },
      ),
    };
  }

  /* ---- 6. session revocation check ------------------------------ */
  /* Each device has its own user_sessions row. Signing out or a password
     change on another device can delete this row without affecting the rest.
     A token with no user id cannot own a row either, so it is refused exactly
     like a revoked one - never looked up with an empty string. */
  const ownerId = id ?? "";
  const sessionId = session.user.session_id ?? null;
  if (!sessionId || !ownerId) {
    console.warn(`[AUTH - DENY] ✕ ${label} — token has no session id | ${who}`);
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Your session is no longer active. Please sign in again." },
        { status: 401 },
      ),
    };
  }

  try {
    const p = await getPool();

    /* SQL decides both windows, so no date is parsed in JS and the server's
       timezone cannot move a boundary. A row is out when it sat idle too
       long or has simply lived too long, however busy it was. */
    const [rows] = await p.query<SessionAgeRow[]>(
      `SELECT session_id,
              created_at < ? AS absolute_expired,
              last_seen_at < ? AS idle_expired,
              last_seen_at < ? AS touch_due
         FROM user_sessions
        WHERE session_id = ? AND user_id = ?
        LIMIT 1`,
      [
        sessionCutoff(SESSION_ABSOLUTE_SECONDS),
        sessionCutoff(SESSION_IDLE_SECONDS),
        sessionCutoff(SESSION_TOUCH_SECONDS),
        sessionId,
        ownerId,
      ],
    );

    const row = rows[0];

    if (!row) {
      console.warn(`[AUTH - DENY] ✕ ${label} — session revoked | ${who}`);
      return {
        ok: false,
        response: NextResponse.json(
          { error: "Your session is no longer active. Please sign in again." },
          { status: 401 },
        ),
      };
    }

    if (Number(row.absolute_expired) === 1 || Number(row.idle_expired) === 1) {
      const why = Number(row.absolute_expired) === 1 ? "absolute" : "idle";
      console.warn(`[AUTH - DENY] ✕ ${label} — session expired (${why}) | ${who}`);

      /* The token is stale, so its row has no further use. Deleting here also
         keeps the table from keeping dead devices around until someone's next
         sign-in happens to prune them. */
      await p
        .execute(`DELETE FROM user_sessions WHERE session_id = ?`, [sessionId])
        .catch((err) => {
          /* The refusal stands even if the tidy-up fails. */
          console.error(`[AUTH - EXPIRE] ✕ ${label} — row not deleted :`, err);
        });

      return {
        ok: false,
        response: NextResponse.json(
          { error: "Your session has expired. Please sign in again." },
          { status: 401 },
        ),
      };
    }

    /* Activity keeps the session alive, but one write an hour is enough to say
       so - the `AND last_seen_at < ?` makes two parallel requests harmless.
       A failed touch must never fail an otherwise valid request. */
    if (Number(row.touch_due) === 1) {
      await p
        .execute(
          `UPDATE user_sessions
              SET last_seen_at = ?
            WHERE session_id = ? AND user_id = ? AND last_seen_at < ?`,
          [
            getCurrentDateTime(),
            sessionId,
            ownerId,
            sessionCutoff(SESSION_TOUCH_SECONDS),
          ],
        )
        .catch((err) => {
          console.error(`[AUTH - TOUCH] ✕ ${label} — touch failed :`, err);
        });
    }
  } catch (err) {
    console.error(`[AUTH - FAILED] ✕ ${label} — session lookup failed :`, err);
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Auth service unavailable" },
        { status: 500 },
      ),
    };
  }

  /* ---- 7. granted ----------------------------------------------- */
  if (DEBUG_AUTH) {
    console.log(`[AUTH - ALLOW] >_ ${label} — access granted | ${who}`);
  }

  return { ok: true, session };
}

/* ------------------------------------------------------------------ */
/*  Convenience wrappers                                               */
/* ------------------------------------------------------------------ */

export const requireSuperAdmin = (opts?: GuardOptions) =>
  requireRole(["super_admin"], opts);

export const requireAdmin = (opts?: GuardOptions) =>
  requireRole(["admin"], opts);

export const requireManager = (opts?: GuardOptions) =>
  requireRole(["manager"], opts);

export const requireAuth = (opts?: GuardOptions) =>
  requireRole(["customer"], opts);

/**
 * Reverse-hierarchy guard — only the listed roles pass.
 *
 * The other wrappers are minimum-rank checks, so a higher role inherits
 * them: `requireManager()` also admits an admin, `requireAdmin()` also
 * admits the super admin. Some actions are the opposite — they belong to
 * one role and a higher role must NOT inherit them. `requireOnlyRole(["customer"])`
 * admits a customer and refuses a manager, admin or super_admin.
 *
 * `allowHigherRoles` is forced to `false` after the caller's options, so the
 * hierarchy cannot be switched back on by accident.
 *
 * @param {UserRole[]} allowed - Exactly the roles allowed; every other role is refused
 * @param {GuardOptions} [opts] - Same options as `requireRole`; the role check is exact
 *
 * @returns {Promise<GuardResult>} `{ ok: true, session }` for an exact match, otherwise the
 * `401` / `403` / `500` response to return
 */
export const requireOnlyRole = (allowed: UserRole[], opts?: GuardOptions) =>
  requireRole(allowed, { ...opts, allowHigherRoles: false });
