import { getRedis } from "./redis.config";

/**
 * Reads one JSON value from Redis.
 *
 * A miss, a Redis outage and a bad client all return `null`, so the caller
 * falls back to the database. A cache failure never breaks the response.
 *
 * @param redis_key - Key from `RedisKeyService`
 * @param label - Log prefix, for example "PUBLIC LANDING PRODUCTS - GET"
 */
export async function readCachedJson<T>(
  redis_key: string,
  label: string,
): Promise<T | null> {
  try {
    const redis = getRedis();
    const cached = await redis.get<T>(redis_key);
    return cached ?? null;
  } catch (err) {
    console.warn(`[${label}] Redis read failed :`, err);
    return null;
  }
}

/**
 * Writes one JSON value to Redis with the key's TTL.
 *
 * Failures are logged and swallowed; the fresh value is still returned to
 * the caller.
 *
 * @param redis_key - Key from `RedisKeyService`
 * @param redis_ttl - Expiry in seconds from `RedisKeyService`
 * @param value - Plain JSON payload to store
 * @param label - Log prefix for a failed write
 */
export async function writeCachedJson<T>(
  redis_key: string,
  redis_ttl: number,
  value: T,
  label: string,
): Promise<void> {
  try {
    const redis = getRedis();
    await redis.set(redis_key, value, { ex: redis_ttl });
  } catch (err) {
    console.warn(`[${label}] Redis write failed :`, err);
  }
}
