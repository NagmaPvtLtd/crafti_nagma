/**
 * ═════════════════════════════════════════════════════════════════════
 *  sessionPolicy — how long a signed-in device stays signed in
 * ═════════════════════════════════════════════════════════════════════
 *
 * Two windows, both UTC, both checked against the `user_sessions` row:
 *
 *   idle      the clock restarts on every use, so an active customer is
 *             never signed out; `.maxAge` of the JWT cookie is this value.
 *   absolute  starts at sign-in and never restarts. A cookie that leaked
 *             once cannot stay useful for the life of the account.
 *
 * `SESSION_TOUCH_SECONDS` is not a lifetime: it is how stale
 * `last_seen_at` may be before the guard rewrites it, so a device that
 * browses for an hour still costs one UPDATE, not hundreds.
 *
 * Everything here is seconds and UTC strings. MySQL compares the stored
 * DATETIME directly (`last_seen_at < ?`), so no date is ever parsed in JS
 * and no server timezone can shift a boundary.
 * ═════════════════════════════════════════════════════════════════════
 */

import { formatSqlDateTime } from "../ValueFetcher/getDateTime.util";

/** Inactivity that ends a session. Also the JWT cookie's `maxAge`. */
export const SESSION_IDLE_SECONDS = 60 * 60 * 24 * 180;

/** Hard limit from sign-in, however active the device is. */
export const SESSION_ABSOLUTE_SECONDS = 60 * 60 * 24 * 365;

/** How stale `last_seen_at` may be before it is rewritten. */
export const SESSION_TOUCH_SECONDS = 60 * 60;

/**
 * @brief Turns a window into the DATETIME boundary SQL compares against.
 *
 * @function sessionCutoff
 * @description A row is past its window when its timestamp is *older* than
 *              this string, so the value is `now - seconds` in UTC.
 *
 * @param {number} seconds - Window length in seconds
 * @param {number} [nowMs] - Clock override, for tests
 *
 * @returns {string} UTC `YYYY-MM-DD HH:MM:SS` boundary
 */
export function sessionCutoff(
  seconds: number,
  nowMs: number = Date.now(),
): string {
  return formatSqlDateTime(new Date(nowMs - seconds * 1000));
}
