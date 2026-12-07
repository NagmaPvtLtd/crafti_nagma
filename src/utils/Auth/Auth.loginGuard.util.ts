import type { Pool, PoolConnection, RowDataPacket } from "mysql2/promise";

import { formatSqlDateTime } from "../ValueFetcher/getDateTime.util";
import {
  planPasswordAttempt,
  type NextPasswordAttempt,
} from "./Auth.loginCooldown.util";

interface PasswordAttemptRow extends RowDataPacket {
  id: string;
  failed_password_attempts: number;
  seconds_since_last_failure: number | null;
}

export interface FailedPasswordAttemptResult {
  attempts: number;
  cooldownTill: Date | null;
}

/**
 * Reads the failure counter behind a password attempt, without a transaction.
 *
 * @async
 * @function readPasswordAttemptState
 * @description One autocommit `SELECT`, so the caller only holds a connection for the
 *              length of a query: verifying a password (bcrypt, ~250 ms) then happens
 *              outside any transaction, and a burst of sign-ins cannot pin every pooled
 *              connection on a write lock that nobody can use until the hashes finish.
 *
 * @param {Pool | PoolConnection} db - The pool, or a connection already checked out
 * @param {string} userId - The account being verified
 *
 * @returns {Promise<NextPasswordAttempt | null>} The count this attempt would make and the
 *          cooldown it would start, or `null` when the account no longer exists
 */
export async function readPasswordAttemptState(
  db: Pool | PoolConnection,
  userId: string,
): Promise<NextPasswordAttempt | null> {
  const [rows] = await db.query<PasswordAttemptRow[]>(
    `SELECT id, failed_password_attempts,
            TIMESTAMPDIFF(SECOND, last_failed_password_at, UTC_TIMESTAMP())
              AS seconds_since_last_failure
       FROM users
      WHERE id = ?`,
    [userId],
  );

  const row = rows[0];
  if (!row) return null;

  return planPasswordAttempt(
    Number(row.failed_password_attempts),
    row.seconds_since_last_failure === null
      ? null
      : Number(row.seconds_since_last_failure),
  );
}

/**
 * Records one failed password verification in a sliding 24-hour window.
 *
 * @async
 * @function recordFailedPasswordAttempt
 * @description `plan` is the decision `readPasswordAttemptState` already returned, so this
 *              only writes it. The `SELECT … FOR UPDATE` lock keeps concurrent failures from
 *              losing an increment, and the transaction closes as soon as the write is done.
 *
 * @param {PoolConnection} conn - A connection checked out for this write
 * @param {string} userId - The account that failed
 * @param {NextPasswordAttempt} [plan] - Reuse a plan already read; re-read when omitted
 *
 * @returns {Promise<FailedPasswordAttemptResult | null>} The stored result, or `null` when the
 *          account no longer exists
 */
export async function recordFailedPasswordAttempt(
  conn: PoolConnection,
  userId: string,
  plan?: NextPasswordAttempt,
): Promise<FailedPasswordAttemptResult | null> {
  await conn.beginTransaction();

  try {
    let decision: NextPasswordAttempt | null = plan ?? null;

    if (!decision) {
      const [rows] = await conn.query<PasswordAttemptRow[]>(
        `SELECT id, failed_password_attempts,
                TIMESTAMPDIFF(SECOND, last_failed_password_at, UTC_TIMESTAMP())
                  AS seconds_since_last_failure
           FROM users
          WHERE id = ?
          FOR UPDATE`,
        [userId],
      );

      const row = rows[0];
      if (!row) {
        await conn.rollback();
        return null;
      }

      decision = planPasswordAttempt(
        Number(row.failed_password_attempts),
        row.seconds_since_last_failure === null
          ? null
          : Number(row.seconds_since_last_failure),
      );
    }

    const { attempts, cooldownTill } = decision;

    await conn.execute(
      `UPDATE users
          SET failed_password_attempts = ?,
              last_failed_password_at = ?,
              cooldown_till = CASE WHEN ? THEN ? ELSE cooldown_till END
        WHERE id = ?`,
      [
        attempts,
        formatSqlDateTime(new Date()),
        cooldownTill !== null,
        cooldownTill ? formatSqlDateTime(cooldownTill) : null,
        userId,
      ],
    );
    await conn.commit();

    return { attempts, cooldownTill };
  } catch (err) {
    await conn.rollback();
    throw err;
  }
}

/** Clears failed-attempt state after a successful password verification. */
export async function clearPasswordAttempts(
  conn: PoolConnection,
  userId: string,
): Promise<void> {
  await conn.execute(
    `UPDATE users
        SET failed_password_attempts = 0,
            last_failed_password_at = NULL,
            cooldown_till = NULL
      WHERE id = ?`,
    [userId],
  );
}
