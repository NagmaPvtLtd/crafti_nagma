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

  /**
   * Cached public storefront payload for one product variant.
   *
   * Every variant gets its own key so editing or deleting a single variant
   * invalidates only that variant's cached page. Twenty-four hours is only
   * the safety net: freshness comes from the writes that invalidate this key
   * directly (product/variant/media edits, wishlist toggles and review
   * submit/hide/delete all call `invalidateVariantCache`).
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
      redis_ttl: ONE_DAY,
    };
  }

  /**
   * Cached lookup from a storefront product request to the selected variant id.
   *
   * `loadProductDetail` resolves the chosen variant from the product skeleton
   * before reading the per-variant payload cache. Remembering that resolution
   * lets repeat page/API requests hit Redis before touching the database.
   * Product/variant writes clear every mapping through
   * `productVariantRefPattern`.
   *
   * @param codeRef - Product code, slug, id or variant SKU from the request
   * @param variantRef - Requested variant SKU or id from `?variant=`, if any
   * @param buyableOnly - Whether only a buyable variant may be picked
   */
  static productVariantRef(
    codeRef: string,
    variantRef: string,
    buyableOnly: boolean,
  ): { redis_key: string; redis_ttl: number } {
    const env = getProduction();
    const dbName = getDBName();
    return {
      redis_key: `${dbName}:product_variant_ref:${env}:${
        buyableOnly ? "buyable" : "any"
      }:${encodeURIComponent(codeRef)}:${encodeURIComponent(variantRef)}`,
      redis_ttl: ONE_DAY,
    };
  }

  /** Match pattern covering every cached product-request → variant mapping. */
  static productVariantRefPattern(): string {
    const env = getProduction();
    const dbName = getDBName();
    return `${dbName}:product_variant_ref:${env}:*`;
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
      redis_ttl: ONE_DAY,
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

  /**
   * Cached version + product context for the public reviews endpoint.
   *
   * The reviews route accepts a version id or SKU and needs the resolved
   * variant id plus product status before it can read its per-page review
   * cache. Product/variant writes clear these keys through
   * `reviewVariantContextPattern`.
   *
   * @param variantRef - Variant id or SKU supplied in the request
   */
  static reviewVariantContext(variantRef: string): {
    redis_key: string;
    redis_ttl: number;
  } {
    const env = getProduction();
    const dbName = getDBName();
    return {
      redis_key: `${dbName}:review_variant_context:${env}:${encodeURIComponent(
        variantRef,
      )}`,
      redis_ttl: ONE_DAY,
    };
  }

  /** Match pattern covering every cached review variant context. */
  static reviewVariantContextPattern(): string {
    const env = getProduction();
    const dbName = getDBName();
    return `${dbName}:review_variant_context:${env}:*`;
  }

  /* ------------------------------------------------------------------ */
  /*  Landing page APIs                                                  */
  /* ------------------------------------------------------------------ */

  /**
   * Cached response of `GET /api/public/landing-page/total-orders-completed`.
   *
   * Twenty-four hours is the safety net; the key is deleted the moment an
   * order is marked delivered (`invalidateLandingCache`).
   */
  static landingTotalOrdersCompleted(): {
    redis_key: string;
    redis_ttl: number;
  } {
    const env = getProduction();
    const dbName = getDBName();
    return {
      redis_key: `${dbName}:landing_total_orders_completed:${env}`,
      redis_ttl: ONE_DAY,
    };
  }

  /**
   * Cached response of `GET /api/public/landing-page/promo-announcement-bar`.
   *
   * Twenty-four hours is the safety net; any `global_values` write deletes
   * the key through `invalidateLandingCache`.
   */
  static landingPromoAnnouncementBar(): {
    redis_key: string;
    redis_ttl: number;
  } {
    const env = getProduction();
    const dbName = getDBName();
    return {
      redis_key: `${dbName}:landing_promo_announcement_bar:${env}`,
      redis_ttl: ONE_DAY,
    };
  }

  /**
   * Cached response of `GET /api/public/landing-page/slider-hero-products`.
   *
   * Twenty-four hours is the safety net; product-studio writes delete the
   * key through `invalidateLandingCache`.
   */
  static landingSliderHeroProducts(): {
    redis_key: string;
    redis_ttl: number;
  } {
    const env = getProduction();
    const dbName = getDBName();
    return {
      redis_key: `${dbName}:landing_slider_hero_products:${env}`,
      redis_ttl: ONE_DAY,
    };
  }

  /**
   * Cached response of `GET /api/public/landing-page/reviews-hero-random`.
   *
   * Twenty-four hours is the safety net; review writes delete the key
   * through `invalidateLandingCache`.
   */
  static landingReviewsHeroRandom(): {
    redis_key: string;
    redis_ttl: number;
  } {
    const env = getProduction();
    const dbName = getDBName();
    return {
      redis_key: `${dbName}:landing_reviews_hero_random:${env}`,
      redis_ttl: ONE_DAY,
    };
  }

  /* ------------------------------------------------------------------ */
  /*  Collections catalogue                                               */
  /* ------------------------------------------------------------------ */

  /**
   * Cached raw rows behind `loadCollectionsCatalogue()` — one key for the
   * whole unfiltered catalogue (products, categories, links, display
   * variants, images, price range). Scope, search and price filtering run
   * in memory per request over these rows, so every query combination
   * (collections pages, category pages, search) shares one cache entry.
   *
   * Twenty-four hours is the safety net; product, variant, category, tag
   * and media writes delete the key through
   * `invalidateCollectionsCatalogueCache`.
   */
  static collectionsCatalogueRows(): {
    redis_key: string;
    redis_ttl: number;
  } {
    const env = getProduction();
    const dbName = getDBName();
    return {
      redis_key: `${dbName}:collections_catalogue_rows:${env}`,
      redis_ttl: ONE_DAY,
    };
  }

  /* ------------------------------------------------------------------ */
  /*  Catalogue SEO                                                      */
  /* ------------------------------------------------------------------ */

  /**
   * Cached metadata lookup for one category or subcategory shelf.
   *
   * The key carries the exact optional parent slug so a subcategory lookup is
   * scoped to its root, matching the route's parent verification. Product,
   * category and media writes clear every SEO entry through
   * `seoCategoryPattern`.
   *
   * @param parentSlug - Root category slug for a subcategory, or `null` for a root
   * @param slug - Category/subcategory slug from the URL
   */
  static seoCategory(
    parentSlug: string | null,
    slug: string,
  ): { redis_key: string; redis_ttl: number } {
    const env = getProduction();
    const dbName = getDBName();
    const scope =
      parentSlug === null
        ? "root"
        : `sub:${encodeURIComponent(parentSlug.trim())}`;
    return {
      redis_key: `${dbName}:seo_category:${env}:${scope}:${encodeURIComponent(
        slug.trim(),
      )}`,
      redis_ttl: ONE_DAY,
    };
  }

  /** Match pattern covering every cached category/subcategory SEO entry. */
  static seoCategoryPattern(): string {
    const env = getProduction();
    const dbName = getDBName();
    return `${dbName}:seo_category:${env}:*`;
  }

  /**
   * Cached product metadata lookup used by Open Graph cards.
   *
   * `variantSku` is the `?variant=` override when one is present, so the
   * cached cover photo follows the requested version. Product writes clear
   * every entry through `seoProductPattern`.
   *
   * @param ref - Product code, slug, id or variant SKU
   * @param variantSku - Requested variant SKU, or `null` for the default
   */
  static seoProduct(
    ref: string,
    variantSku: string | null,
  ): { redis_key: string; redis_ttl: number } {
    const env = getProduction();
    const dbName = getDBName();
    return {
      redis_key: `${dbName}:seo_product:${env}:${encodeURIComponent(
        ref.trim(),
      )}:${encodeURIComponent((variantSku ?? "").trim())}`,
      redis_ttl: ONE_DAY,
    };
  }

  /** Match pattern covering every cached product SEO entry. */
  static seoProductPattern(): string {
    const env = getProduction();
    const dbName = getDBName();
    return `${dbName}:seo_product:${env}:*`;
  }
}
