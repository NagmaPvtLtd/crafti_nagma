import type { Pool, PoolConnection, RowDataPacket } from "mysql2/promise";

import { getRedis } from "../../lib/Redis/redis.config";
import { RedisKeyService } from "../../services/RedisKey.service";
import { formatSqlDateTime } from "../ValueFetcher/getDateTime.util";
import {
  LOGIN_COOLDOWN_MS,
  MAX_FAILED_PASSWORD_ATTEMPTS,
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

/* -------------------------------------------------------------------------- */
/*  Per-IP failure counter                                                    */
/* -------------------------------------------------------------------------- */

/** What one IP bucket has used, and when its cooldown ends if it is locked. */
export interface IpFailureResult {
  failures: number;
  cooldownTill: Date | null;
}

/** The answer for a request with no usable IP — nothing to count, nothing locked. */
const NO_IP_FAILURE: IpFailureResult = { failures: 0, cooldownTill: null };

/**
 * Turns a Redis TTL into a cooldown end.
 *
 * @function cooldownFromTtl
 * @description A missing or non-positive TTL (key evicted, or a counter written
 *              without one) still has to produce a bounded wait, so it falls back
 *              to the full cooldown window rather than reporting "not cooling".
 *
 * @param {number} ttlSeconds - Result of `TTL` on the counter key
 * @param {number} [now] - Current timestamp in ms (default: `Date.now()`)
 *
 * @returns {Date} When the cooldown ends
 */
function cooldownFromTtl(ttlSeconds: number, now = Date.now()): Date {
  const ms = ttlSeconds > 0 ? ttlSeconds * 1000 : LOGIN_COOLDOWN_MS;
  return new Date(now + ms);
}

/**
 * Reads one IP bucket's failure counter without changing it.
 *
 * @async
 * @function readIpFailureState
 * @description Used to know whether this request is already locked before the
 *              password is compared. A Redis outage returns "not cooling": the
 *              IP dimension fails open, because losing Redis must never turn into
 *              a site-wide login outage.
 *
 * @param {string | null} ip - Bucket key from `clientIpBucket`
 *
 * @returns {Promise<IpFailureResult>} Failures used and the cooldown end, if any
 */
export async function readIpFailureState(
  ip: string | null,
): Promise<IpFailureResult> {
  if (!ip) return NO_IP_FAILURE;

  try {
    const redis = getRedis();
    const { redis_key } = RedisKeyService.loginFailure(ip);

    const failures = Number(await redis.get<number>(redis_key)) || 0;
    if (failures < MAX_FAILED_PASSWORD_ATTEMPTS) {
      return { failures, cooldownTill: null };
    }

    const ttl = Number(await redis.ttl(redis_key));
    return { failures, cooldownTill: cooldownFromTtl(ttl) };
  } catch (err) {
    console.warn("[LOGIN - IP] ✕ Counter read failed, failing open :", err);
    return NO_IP_FAILURE;
  }
}

/**
 * Counts one wrong password against the requesting IP.
 *
 * @async
 * @function recordIpFailure
 * @description `INCR` is atomic, so a parallel burst of guesses can never lose an
 *              increment and slip past the threshold. `EXPIRE` is set only on the
 *              first increment: refreshing it on every guess would let an attacker
 *              hold the IP in cooldown indefinitely, and the window is meant to
 *              end on its own.
 *
 * @param {string | null} ip - Bucket key from `clientIpBucket`
 *
 * @returns {Promise<IpFailureResult>} Failures used and the cooldown end, if any
 */
export async function recordIpFailure(
  ip: string | null,
): Promise<IpFailureResult> {
  if (!ip) return NO_IP_FAILURE;

  try {
    const redis = getRedis();
    const { redis_key, redis_ttl } = RedisKeyService.loginFailure(ip);

    const failures = Number(await redis.incr(redis_key));
    if (failures === 1) await redis.expire(redis_key, redis_ttl);

    if (failures < MAX_FAILED_PASSWORD_ATTEMPTS) {
      return { failures, cooldownTill: null };
    }

    const ttl = Number(await redis.ttl(redis_key));
    return { failures, cooldownTill: cooldownFromTtl(ttl) };
  } catch (err) {
    console.warn("[LOGIN - IP] ✕ Counter write failed, failing open :", err);
    return NO_IP_FAILURE;
  }
}

/**
 * Clears one IP bucket after a correct password.
 *
 * @async
 * @function clearIpFailures
 * @description The correct password lifts the lock, so the counter that produced
 *              it goes too — otherwise a legitimate sign-in would leave the address
 *              one guess away from a fresh cooldown.
 *
 * @param {string | null} ip - Bucket key from `clientIpBucket`
 *
 * @returns {Promise<void>} Resolves once the key is gone (or the attempt failed)
 */
export async function clearIpFailures(ip: string | null): Promise<void> {
  if (!ip) return;

  try {
    const redis = getRedis();
    const { redis_key } = RedisKeyService.loginFailure(ip);
    await redis.del(redis_key);
  } catch (err) {
    console.warn("[LOGIN - IP] ✕ Counter clear failed :", err);
  }
}
