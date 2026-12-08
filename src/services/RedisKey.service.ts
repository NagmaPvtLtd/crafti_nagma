import { ONE_DAY, ONE_HOUR } from "../utils/TTL.util";
import { getDBName } from "../utils/ValueFetcher/getDBName.util";
import { getProduction } from "../utils/ValueFetcher/getProduction.util";

/**
 * @brief Centralized Redis key + TTL builder.
 *
 * @description
 * Every Redis entry the app writes should get its key and TTL from here
 * so namespacing and expiration stay consistent and auditable.
 */
export class RedisKeyService {
  static heartbeat(): { redis_key: string; redis_ttl: number } {
    const env = getProduction();
    const dbName = getDBName();
    return {
      redis_key: `${dbName}:heartbeat_last_check:${env}`,
      redis_ttl: ONE_HOUR,
    };
  }

  /**
   * Cached MaxMind verdict for one client IP.
   *
   * The IP is part of the key so each address gets one key; @upstash/redis
   * percent-encodes it under the hood, so IPv6 colons are safe.
   *
   * @param ip - The client IP the cached intel belongs to
   */
  static geoIntel(ip: string): { redis_key: string; redis_ttl: number } {
    const env = getProduction();
    const dbName = getDBName();
    return {
      redis_key: `${dbName}:geo_intel:${env}:${ip}`,
      redis_ttl: ONE_HOUR,
    };
  }

  /**
   * Wrong-password counter for one client IP bucket.
   *
   * The bucket is an IPv4 address or an IPv6 `/64` prefix (see
   * `Auth.clientIp.util`), and it is already percent-safe for the REST client.
   * The TTL is the login cooldown, so the counter and the lock expire together.
   *
   * @param ip - The client IP bucket the failures belong to
   */
  static loginFailure(ip: string): { redis_key: string; redis_ttl: number } {
    const env = getProduction();
    const dbName = getDBName();
    return {
      redis_key: `${dbName}:login_fail:${env}:${ip}`,
      redis_ttl: ONE_DAY,
    };
  }

  static settingsKey(): { redis_key: string; redis_ttl: number } {
    const env = getProduction();
    const dbName = getDBName();
    return {
      redis_key: `${dbName}:setting_toggle_cache:${env}`,
      redis_ttl: ONE_HOUR * 24,
    };
  }
}
