import type { Pool, RowDataPacket } from "mysql2/promise";

import type { UserRole } from "../../types/User/UserRow.types";
import { hasRoleAtLeast } from "../Auth/Auth.requireRole.util";
import {
  NAV_COUNT_DEFINITIONS,
  type NavCountDefinition,
} from "./navCounts.config";

/** Map of `NavLink.href` → pending count, e.g. `{ "/manager/orders": 3 }`. */
export type NavCounts = Record<string, number>;

interface TotalRow extends RowDataPacket {
  total: number | string;
}

/**
 * Runs the counter queries the given role is allowed to see.
 *
 * Every visible definition is included in the result (0 when its query finds
 * nothing), so the client can look counts up by `href` without caring which
 * entries exist. A failed query is logged and reported as 0 rather than
 * breaking the whole dropdown.
 */
export async function loadNavCounts(
  pool: Pool,
  role: UserRole,
): Promise<NavCounts> {
  const visible: NavCountDefinition[] = NAV_COUNT_DEFINITIONS.filter((def) =>
    hasRoleAtLeast(role, def.minRole),
  );

  const entries = await Promise.all(
    visible.map(async (def): Promise<[string, number]> => {
      try {
        const [rows] = await pool.query<TotalRow[]>(def.sql);
        return [def.href, Number(rows[0]?.total ?? 0)];
      } catch (err) {
        console.error(`[NAV COUNTS] failed for ${def.href}`, err);
        return [def.href, 0];
      }
    }),
  );

  return Object.fromEntries(entries);
}
