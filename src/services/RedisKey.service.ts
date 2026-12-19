import {
  FIVE_MINUTES,
  ONE_DAY,
  ONE_HOUR,
  ONE_MINUTE,
} from "../utils/TTL.util";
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

  /**
   * Cached public storefront payload for one product variant.
   *
   * Every variant gets its own key so editing or deleting a single variant
   * invalidates only that variant's cached page. Five minutes bounds any
   * other product-level change (for example a new review) until the next
   * write-through invalidates the key directly.
   *
   * @param variantId - The variant id the cached product page belongs to
   */
  static productVariant(variantId: string): {
    redis_key: string;
    redis_ttl: number;
  } {
    const env = getProduction();
    const dbName = getDBName();
    return {
      redis_key: `${dbName}:product_variant:${env}:${variantId}`,
      redis_ttl: FIVE_MINUTES,
    };
  }

  /**
   * Cached public review list for one product variant page.
   *
   * One key per variant + page + page-size combination. The viewer state
   * (`signedIn`, `hasReview`, `reviewPending`) is per shopper and is never
   * stored here; only the shared list, summary and pagination are cached.
   * Every review mutation drops all pages of that variant through
   * `productReviewsPattern`.
   *
   * @param variantId - The variant id the reviews belong to
   * @param page - 1-based page number
   * @param limit - Page size
   */
  static productReviews(
    variantId: string,
    page: number,
    limit: number,
  ): { redis_key: string; redis_ttl: number } {
    const env = getProduction();
    const dbName = getDBName();
    return {
      redis_key: `${dbName}:product_reviews:${env}:${variantId}:${page}:${limit}`,
      redis_ttl: FIVE_MINUTES,
    };
  }

  /**
   * Match pattern covering every cached page of one variant's reviews.
   *
   * Used by invalidation when a review is submitted, approved, hidden or
   * deleted, so no page of that variant keeps serving a stale list.
   *
   * @param variantId - The variant id whose review pages are stale
   */
  static productReviewsPattern(variantId: string): string {
    const env = getProduction();
    const dbName = getDBName();
    return `${dbName}:product_reviews:${env}:${variantId}:*`;
  }

  /* ------------------------------------------------------------------ */
  /*  Landing page APIs                                                  */
  /* ------------------------------------------------------------------ */

  /**
   * Cached response of `GET /api/public/landing-page/total-orders-completed`.
   *
   * One minute: short enough that a newly delivered order shows up soon,
   * long enough that a burst of landing visits counts the orders once.
   */
  static landingTotalOrdersCompleted(): {
    redis_key: string;
    redis_ttl: number;
  } {
    const env = getProduction();
    const dbName = getDBName();
    return {
      redis_key: `${dbName}:landing_total_orders_completed:${env}`,
      redis_ttl: ONE_MINUTE,
    };
  }

  /**
   * Cached response of `GET /api/public/landing-page/promo-announcement-bar`.
   *
   * One minute, so a manager's edit shows on the landing page shortly after
   * saving while repeated visits do not read `global_values` each time.
   */
  static landingPromoAnnouncementBar(): {
    redis_key: string;
    redis_ttl: number;
  } {
    const env = getProduction();
    const dbName = getDBName();
    return {
      redis_key: `${dbName}:landing_promo_announcement_bar:${env}`,
      redis_ttl: ONE_MINUTE,
    };
  }

  /**
   * Cached response of `GET /api/public/landing-page/slider-hero-products`.
   *
   * Five minutes: the strip is featured picks plus a random filler draw, and
   * a cached draw serves every visitor in the window from one query.
   */
  static landingSliderHeroProducts(): {
    redis_key: string;
    redis_ttl: number;
  } {
    const env = getProduction();
    const dbName = getDBName();
    return {
      redis_key: `${dbName}:landing_slider_hero_products:${env}`,
      redis_ttl: FIVE_MINUTES,
    };
  }

  /**
   * Cached response of `GET /api/public/landing-page/reviews-hero-random`.
   *
   * Five minutes: one random draw of approved reviews is shared by every
   * landing visit inside the window instead of running the ranked query.
   */
  static landingReviewsHeroRandom(): {
    redis_key: string;
    redis_ttl: number;
  } {
    const env = getProduction();
    const dbName = getDBName();
    return {
      redis_key: `${dbName}:landing_reviews_hero_random:${env}`,
      redis_ttl: FIVE_MINUTES,
    };
  }
}
