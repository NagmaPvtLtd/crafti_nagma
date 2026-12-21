import { getPool } from "../../../../lib/Database/main.db";
import { apiError, noStore } from "../../../../utils/Api/apiResponse.util";
import { requireAuth } from "../../../../utils/Auth/Auth.requireRole.util";
import { loadNavCounts } from "../../../../utils/NavCounts/navCounts.util";

/**
 * Returns the pending counts shown as badges in the profile menu.
 *
 * @async
 * @function GET
 * @description Behind `requireAuth()`. The response only contains the
 *              counters the signed-in user's role may see (see
 *              `src/utils/NavCounts/navCounts.config.ts`), keyed by the
 *              navbar link `href`. Customers get an empty `counts` object.
 *
 * @returns {Promise<NextResponse>} `no-store` JSON response with
 *   `{ ok: true, counts }`, where `counts` maps a nav `href` to its number.
 *
 * @throws {401} Unauthorized - No session, inactive account, or no session id
 * @throws {500} `SERVER_ERROR` - Database failure while reading the counts
 */
export async function GET() {
  const guard = await requireAuth({
    label: "GET /api/user/nav-counts",
  });
  if (!guard.ok) return guard.response;

  const role = guard.session.user.role;
  if (!role) {
    return noStore({ ok: true, counts: {} });
  }

  try {
    const pool = await getPool();
    const counts = await loadNavCounts(pool, role);
    return noStore({ ok: true, counts });
  } catch (err) {
    console.error("[USER NAV COUNTS - GET]", err);
    return apiError(500, "SERVER_ERROR", "Could not load menu counts");
  }
}
