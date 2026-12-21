# Landing page — product loop, reviews and live happy-customer count

This document describes the public home page at `/` (and its `/hi` locale
counterpart) as it stands today: the components, the landing-only API tree,
how the product and review strips choose their cards, and how the customer
figure stays live without blocking the first paint.

> Every landing-specific API lives under
> `src/app/api/public/landing-page/`. Do not add a new landing request to the
> heavy `/api/public/collections` route, and do not put a landing-only route
> somewhere else in `src/app/api/public/`.

## 1. Related files

| Layer                       | File                                                              |
| --------------------------- | ----------------------------------------------------------------- |
| Route                       | `src/app/[locale]/page.tsx`                                       |
| Page composition            | `src/app/(components)/Pages/Landing.tsx`                          |
| Product strip               | `src/app/(components)/Pages/LandingProducts.tsx`                  |
| Review strip + overlay      | `src/app/(components)/Pages/LandingReviews.tsx`                   |
| Product picker / DTO mapper | `src/utils/Product/landingProducts.util.ts`                       |
| Shared strip slot count     | `src/utils/Product/landingProducts.constants.ts`                  |
| Live customer hook          | `src/app/(components)/utils/useHappyCustomers.ts`                 |
| About-page wrapper          | `src/app/(components)/utils/HappyCustomersValue.tsx`              |
| Smooth counter              | `src/app/(components)/utils/AnimatedCount.tsx`                    |
| Landing DTOs                | `src/types/Collection.types.ts`, `src/types/Order.types.ts`       |
| API — products              | `src/app/api/public/landing-page/slider-hero-products/route.ts`   |
| API — reviews               | `src/app/api/public/landing-page/reviews-hero-random/route.ts`    |
| API — completed orders      | `src/app/api/public/landing-page/total-orders-completed/route.ts` |
| API — promo strip text      | `src/app/api/public/landing-page/promo-announcement-bar/route.ts` |
| Promo strip (top of site)   | `src/app/(components)/utils/PromoAnnouncementBar.tsx`             |

## 2. Page composition and strip placement

`Landing.tsx` owns all copy and section order. Text comes from the `home.*`
message namespace; icons, numbers and hrefs stay in code.

`LandingProducts` is mounted twice because the strip sits in two different
places depending on viewport:

- **Phones** (`sm:hidden`): inside the hero copy, directly above the
  **View collections** button, after the hero description.
- **Tablet / desktop** (`hidden sm:block`): a section between two
  `SectionDivider`s, above the four-info strip (`120+ customers`,
  `100% handmade`, `1-2 week`, `India-Wide`).

The strip's `onItemsChange` prop reports whether it has cards. The desktop
section renders its dividers and its `py` padding only when that is `true`, so
an empty or failed catalogue takes the strip, both dividers and the gap between
the hero and the info strip with it — no divider is left framing nothing. The
phone divider is not tied to the strip: there the cards live inside the hero, so
the divider between hero and info strip stays regardless.

Both copies are separate React trees and React Strict Mode mounts each effect
twice in development. `LandingProducts.tsx` keeps one module-level in-flight
promise, so the four mounts result in one network request and both layouts
show the same random draw. The promise clears when it settles, so a later
navigation draws again.

## 3. Landing API tree

All four endpoints are public `GET` routes, run on the Node runtime, set
`dynamic = "force-dynamic"`, and return `Cache-Control: no-store` to the
browser. Each route caches its JSON payload in Redis with
`readCachedJson()` / `writeCachedJson()` (`src/lib/Redis/redisCache.util.ts`)
and a key from `RedisKeyService`. On a cache miss the route reads the database,
writes the payload with the key's TTL, and returns it. A cache hit returns the
stored payload without a database query. A Redis error is logged and treated
as a miss, so the database result is still returned. Each catches database
errors and returns a JSON `500`; the client treats failure as a decorative,
non-blocking failure.

| Endpoint                                          | Returns                                          | Used by                | Redis TTL |
| ------------------------------------------------- | ------------------------------------------------ | ---------------------- | --------- |
| `/api/public/landing-page/slider-hero-products`   | `{ ok: true, products: LandingProduct[] }`       | `LandingProducts`      | 24 hours  |
| `/api/public/landing-page/reviews-hero-random`    | `{ ok: true, reviews: PublicSpotlightReview[] }` | `LandingReviews`       | 24 hours  |
| `/api/public/landing-page/total-orders-completed` | `{ ok: true, count: number }`                    | `useHappyCustomers`    | 24 hours  |
| `/api/public/landing-page/promo-announcement-bar` | `{ ok: true, text: string }`                     | `PromoAnnouncementBar` | 24 hours  |

Every key is namespaced with the database name and environment
(`RedisKeyService`), so local and production caches never share values. The TTL
is only a safety net: every write that changes one of these payloads deletes
the key through `invalidateLandingCache()` — product-studio edits, review
submit/hide/delete, `global_values` edits and an order marked delivered — so a
featured change, new review, delivered order or promo edit shows immediately.

The global `/api/public/heartbeat` remains outside this folder because it is
not landing-specific.

## 4. Product strip

### 4.1 Picking the cards

`getLandingProducts()` in `landingProducts.util.ts` does the selection; the
client only renders the returned order. `LANDING_STRIP_SLOTS = 20` is shared by
the route and the client.

Candidates must be `products.status = 'active'` and have at least one active
`product_variants` row.

1. **Featured first.** Every active, sellable product with
   `COALESCE(is_featured, 0) = 1`, ordered like the catalogue:
   `orders_count DESC, created_at DESC`.
2. **Random fillers.** Remaining slots are filled from products with
   `COALESCE(is_featured, 0) = 0` using `ORDER BY RAND()`. The `= 0` filter
   is what guarantees a featured product cannot be picked twice.
3. **Hard cap.** At most 20 products. A defensive `Set` removes duplicates
   if `is_featured` changes between the two queries.

The result can be shorter than 20 when the catalogue does not have that many
sellable products. The client slices to 20 again only as a guard.

### 4.2 Card data

The payload is deliberately flat and smaller than the collections payload:

```json
{
  "id": "prod_...",
  "name": "Hand Embroidered Floral Hair Clips – Set of 3",
  "briefDescription": "Set of 3 hand-embroidered floral ...",
  "imageUrl": "https://ik.imagekit.io/.../clips.webp",
  "imageUrls": [
    "https://ik.imagekit.io/.../clips.webp",
    "https://ik.imagekit.io/.../clips-2.webp"
  ],
  "reviews": { "average": 4.5, "count": 2 },
  "href": "/collections/all/made-to-order/hand-embroidered-floral-hair-clips/LISD-P2601-8BY3-SET-OF-3"
}
```

No price, code, stock, description HTML, category tree, search metadata, or
review list is sent: the card renders no price, so the payload carries no
`priceFrom`.

The display variant follows the same rule as the collections page
(`collectionsCatalogue.util.ts`): featured active variant first, then the oldest
active complete variant (`v.is_featured DESC, v.created_at ASC, v.id ASC`,
filtered by `COMPLETE_VARIANT`); the plainest-pack (fewest non-default option
values) ordering is no longer used here. The image is the first image of that
variant, falling back to the photos of the product's other complete variants
(never product-level photos). `href` is built with
`buildProductHref(slug, category, subcategory, display.sku)`, so it is the
canonical **variant** URL `/collections/{category}/{subcategory}/{productSlug}/{variantSku}`
(`all` when there is no category/subcategory; no `?variant=`), and a card click
opens the exact version shown.

### 4.3 Card UI and Embla

- Photo is 56px (`sm:68px`), title is clamped to two lines, and the brief
  description sits under it on one line, ellipsised (`truncate`; full text is in
  the `title` attribute). A product with no copy simply drops that line.
- The rating comes last and is **always** rendered, so every card stacks the
  same way: five stars plus `4.5 (2)` when the product has reviews, and five
  muted stars plus `No reviews yet` when it has none — the line never
  disappears and never swaps places with the description.
- Price is never shown.
- Cards are 1/2 width on phones, 1/3 at `sm`, 1/4 at `lg`, 1/5 at `xl`.
- Embla uses `loop: true`, `align: "start"`, `containScroll: false`,
  `dragFree: true`.
- Autoplay advances every 2600ms only when there are at least four items; it
  pauses on hover, pointer down/up and when the tab is hidden.
- The overflow viewport has `py-2` so the card's `shadow-sm` is not clipped.
  White-to-transparent fades sit over both ends (`w-6`, `sm:w-20`).
- On a desktop pointer (`hover: hover` and `pointer: fine`), hovering the left
  20% of the photo steps back through `imageUrls` and the right 20% steps
  forward, with a slow horizontal slide between photos (1600 ms between moves,
  700 ms slide). The middle 60% does nothing and the cursor stays a pointer.
  Touch devices keep a single static photo.
- Only the first photo loads with the card. Hovering a side zone loads up to the
  next three photos in that direction, and each slide keeps that three-photo
  look-ahead. Unhovered cards never fetch their extra photos.
- A failed or empty request returns `null`, leaving no gap. It also reports
  `false` through `onItemsChange`, which removes the desktop dividers around
  the strip (see §2).

> Keep `DISPLAY_VARIANT_SELECT` in this module in sync with the one in
> `src/utils/Product/collectionsCatalogue.util.ts` (the loader behind
> `/api/public/collections`) and the default pick in `loadProductDetail()`. They
> intentionally quote the same version.

## 5. Review strip

`LandingReviews.tsx` fetches `/api/public/landing-page/reviews-hero-random`.
The endpoint is fixed at **10 cards**; no `limit` query parameter exists.

### 5.1 Selection

- Only approved reviews (`is_hidden = 0`).
- Random order, drawn with `ORDER BY RAND()`. The draw is cached for five
  minutes (`RedisKeyService.landingReviewsHeroRandom()`), and every request in
  that window receives the same cached set of reviews.
- When more than 10 approved reviews exist, a window function ranks reviews
  per shopper (`COALESCE(user_id, reviewer_name)`) and keeps only rank 1, so
  one person cannot fill the strip. With 10 or fewer, all reviews are kept so
  the strip is not half empty.
- Reviewer avatars come from `users.google_profile_picture`; a missing image
  falls back to initials in `UserAvatar`.

### 5.2 Cards and overlay

The card shows only stars, the optional title, the comment clamped to three
lines, and the reviewer avatar/name. The product/version and price line stays
out of the card. Clicking opens the full-screen overlay, which carries the
full comment and the `Open product` link (version preselected when possible).
The overlay is portaled, locks body scroll, and closes on Esc or the cross.

The strip loops when there is more than one review and exposes previous / next
buttons; edge fades dissolve cards into the page. It does not autoplay.

While loading it shows a skeleton; a failed request shows the localized
`reviewsUnavailable` message; an empty draw shows the review invitation.

## 6. Live happy-customer figure

There is no hard-coded base number any more. The displayed figure is exactly
what the API returns:

```text
delivered orders + global_values.OFFLINE_ORDERS_COUNT
```

The offline part is read server-side through
`GlobalValues.getOfflineOrdersCount()`; a missing, inactive or non-numeric value
contributes 0. The completed-orders response is cached for 24 hours
(`RedisKeyService.landingTotalOrdersCompleted()`), but the key is deleted the
moment an order is marked delivered or `OFFLINE_ORDERS_COUNT` is edited on
`/manager/global-values` (`invalidateLandingCache()`), so those changes show
immediately.

`useHappyCustomers` shares one in-flight request across all mounted consumers
(landing hero, landing stats, About stats, and Strict Mode duplicates). The
odometer does not wait for that request, hydration or even JS to load:
`AnimatedCount` renders its slow `0 → 100` creep (`pendingCap`, `pendingDurationMs`
6000 ms) as a pure-CSS odometer in the server HTML, so the wheels start moving on
the page's very first paint. It keeps creeping while the request is in flight
and rests at plain `100` only if the real value is still missing. A failed
response still settles with `0`, so a shopper is never left waiting on a number
that will not finish.

If the data arrives while the creep is still running, JS reads how far the CSS
roll has got and hands that exact value to the rolling columns, which speed up
immediately from the visible digit straight to the final count — no pause or
checkpoint at `100`. The arrival run takes 2000 ms by default on an **ease-out
quadratic** curve (`easeOutQuad`): visibly faster than the creep, then easing
into the final digit so it reads as a full stop instead of a jump. Because the
creep's current number is where the real run starts, the two read as one
continuous motion. Assistive technology reads the final value once, never the
intermediate frames, and `prefers-reduced-motion` jumps straight to it (the
placeholder does not tick either). The same number is used in the hero rating
line, the four-stat strip, and the About page (`HappyCustomersValue`). The
number is computed on the client, so `about.stats.customers.value` stays out of
`en.json` / `hi.json`.

`completed` currently means `orders.order_status = 'delivered'`. When the
orders module grows, revisit whether a shopper with several orders should
count once (`COUNT(DISTINCT user_id)`) — keep the `{ ok, count }` shape stable.

## 7. Copy and translations

- Page copy: `home.*`.
- Strip aria label, rating label, no-review fallback: `homeStrip.*`.
- Review section headings and fallback messages: `home.testimonials.*` and
  `home.reviews*`.

Keep `en.json` and `hi.json` at parity:

```bash
node scripts/i18n-check.mjs
```

Product names, review text and brief descriptions come from the database and
are not translated.

## 8. Adding or changing a landing endpoint

1. Create `src/app/api/public/landing-page/<name>/route.ts`.
2. Keep it a public `GET`; add `dynamic = "force-dynamic"` and
   `runtime = "nodejs"`.
3. Select only the columns the card needs. Do not proxy the collections
   payload.
4. Add a key and TTL method to `RedisKeyService` (namespaced with database
   name and environment), then read and write the payload with
   `readCachedJson()` / `writeCachedJson()` so the route survives Redis
   failures.
5. Return `Cache-Control: no-store`; on failure return a readable JSON `500`
   and log with a `[PUBLIC ...]` prefix.
6. Dedupe client requests when two layouts mount the same data.
7. Update this document if the contract, selection rule or cache TTL changes.

## 9. Verification

```bash
npx tsc --noEmit
npx eslint "src/app/(components)/Pages/Landing*.tsx" \
  "src/app/(components)/utils/useHappyCustomers.ts" \
  "src/utils/Product/landingProducts.util.ts" \
  "src/app/api/public/landing-page"
node scripts/i18n-check.mjs
```

On `/`, the network panel should show one slider request, one completed-
orders request, and the reviews request — even though two product strips are
mounted. The strip should have no `₹`, show `4.5 (2)` for reviewed products,
and show `No reviews yet` under the description for products without any —
every card keeps the same three-line stack either way.
