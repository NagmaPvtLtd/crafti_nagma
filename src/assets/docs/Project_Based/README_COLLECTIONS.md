# Storefront collections — routes, data flow and UI/UX structure

This document explains how the public **collections** area works end to end: the
routes, the public APIs feeding them, the variant-scoped review module, the
components that render them, and the UI decisions behind each screen. It
describes the code as it stands today; the section marked **Known gaps** lists the
limits the module accepts.

Related files:

| Layer                       | File                                                                                |
| --------------------------- | ----------------------------------------------------------------------------------- |
| Collections landing         | `src/app/(components)/Pages/Collections.tsx`                                        |
| Category / subcategory page | `src/app/(components)/Pages/CollectionBrowse.tsx`                                   |
| Single product page         | `src/app/(components)/Pages/CollectionProduct.tsx`                                  |
| Shared product card         | `src/app/(components)/Pages/CollectionCard.tsx`                                     |
| Category tile / list        | `src/app/(components)/Pages/CategoryCard.tsx`, `src/app/(components)/Pages/CategoryList.tsx` |
| Hover slide gallery on cards| `src/app/(components)/utils/HoverSlideGallery.tsx`                                  |
| Full-screen photo viewer    | `src/app/(components)/utils/PhotoViewer.tsx`                                        |
| URL helpers                 | `src/utils/Product/productHref.util.ts`, `src/utils/Url/url.util.ts`, `src/utils/Product/productRoute.util.ts` |
| Catalogue loader            | `src/utils/Product/collectionsCatalogue.util.ts`, `src/utils/Product/productDetail.util.ts` |
| Reviews section             | `src/app/(components)/Pages/Reviews/ProductReviews.tsx`                             |
| Review composer             | `src/app/(components)/Pages/Reviews/ReviewForm.tsx`                                 |
| Review queries / formatter  | `src/utils/Review/review.util.ts`, `src/utils/Review/formatRating.util.ts`          |
| API — list / tree           | `src/app/api/public/collections/route.ts`                                           |
| API — one product           | `src/app/api/public/collections/product/route.ts`                                   |
| API — reviews list / submit | `src/app/api/public/reviews/route.ts`, `src/app/api/user/review-submit/route.ts` |
| API — home review strip     | `src/app/api/public/landing-page/reviews-hero-random/route.ts`                       |
| Shared DTOs                 | `src/types/Collection.types.ts`                                                     |

---

## 1. Routes

| Route                                                              | File                                                                                     | Renders                                                  |
| ------------------------------------------------------------------ | ---------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| `/collections`                                                     | `src/app/[locale]/collections/page.tsx`                                                  | `Collections`                                            |
| `/categories`                                                      | `src/app/[locale]/categories/page.tsx`                                                   | `CategoryList` — every category with products, as a grid |
| `/collections/[category]`                                          | `src/app/[locale]/collections/[category]/page.tsx`                                       | `CollectionBrowse`                                       |
| `/collections/[category]/[subcategory]`                            | `src/app/[locale]/collections/[category]/[subcategory]/page.tsx`                         | `CollectionBrowse` (with `subcategory`)                  |
| `/collections/[category]/[subcategory]/[baseSlug]`                 | `src/app/[locale]/collections/[category]/[subcategory]/[baseSlug]/page.tsx`              | `CollectionProduct` (base product page)                  |
| `/collections/[category]/[subcategory]/[baseSlug]/[variantCode]`   | `src/app/[locale]/collections/[category]/[subcategory]/[baseSlug]/[variantCode]/page.tsx`| `CollectionProduct` (variant page)                       |
| `/search`                                                          | `src/app/[locale]/search/page.tsx`                                                       | `SearchProducts`                                         |

Each collections route also has its own `opengraph-image.tsx`; the product routes
have `[baseSlug]/loading.tsx` next to them.

The category/subcategory/browse pages are thin server components: they
`await params` (Next 16 async params), decode the slugs, load
`loadCollectionsCatalogue()` on the server for SEO/JSON-LD and pass the result
to `CollectionBrowse` as `initialData` (it only fetches on the client when
`initialData` is absent). The product routes are server components too: they call
`resolveProductRoute()` and `loadProductDetail()` on the server, emit
`productJsonLd` + `productBreadcrumbJsonLd` and hand the loaded response to
`CollectionProduct` as `initialData`, so the first paint already shows the open
variant and the client does **not** fetch the product on mount. Fetching a
different variant (option change) still goes through the public product API.

### URL conventions

- Product links are built **server-side** with `buildProductHref()` in
  `src/utils/Product/productHref.util.ts`, which delegates to `getProductPath()` /
  `getVariantPath()` in `src/utils/Url/url.util.ts`, and shipped as `href` on each
  product. Components never assemble these paths themselves.
- Base product page: `/collections/{category}/{subcategory}/{baseSlug}` (the
  product's own ranking page). Variant page: `/collections/{category}/{subcategory}/{baseSlug}/{variantCode}`.
- When a product has no root category the segment is `all`; when it has no
  subcategory the segment is `all` too. So an uncategorised product lives at
  `/collections/all/all/{productSlug}` (or `.../{productSlug}/{variantSku}`).
- `{baseSlug}` is the product **slug** and `{variantCode}` is the variant **SKU**
  (not the product code or a database id), URL-encoded on build and decoded in
  the page. Empty category/subcategory segments fall back to `all`.
- There is no `?variant=` query parameter any more. On load the client rewrites
  the address bar to the canonical path for the shown variant (using
  `window.history.replaceState` via `replaceVariantPath()`), and every option
  change rewrites the pathname to the new SKU the same way, so a copied link
  reopens exactly the variant it was copied from. Any legacy `?variant=` is
  stripped from the URL.
- `resolveProductRoute()` canonicalises the URL with a permanent redirect when
  the segments do not match the product's real category/subcategory/slug, and
  redirects a legacy base-product URL that actually named a variant SKU to the
  variant path. A `[variantCode]` that is not an active variant of the product
  returns 404.
- Category and subcategory pages look products up by **slug**, case-insensitively.
- The category/subcategory segments in the product URL are cosmetic for the
  lookup (the slug in `{baseSlug}` is what resolves the product), but they are
  canonicalised to the product's real refs so the breadcrumb matches the path a
  shopper sees.

---

## 2. Data flow

```
/collections ───────► GET /api/public/collections
/collections/A ─────► GET /api/public/collections?category=A
/collections/A/B ───► GET /api/public/collections?category=A&subcategory=B
                       (also called server-side by the category/subcat page
                        as loadCollectionsCatalogue() for initialData)

product page ───────► server: loadProductDetail() -> CollectionProduct initialData
option change ──────► GET /api/public/collections/product
                         ?code=<product code/slug/id>&variant=<sku>
```

The browse/landing pages call the API through axios (no auth); the category and
product routes call the same loaders directly on the server.

Both endpoints are **public and unauthenticated** — they sit under
`/api/public/...`, so `src/proxy.ts` does not gate them. Only `products.status =
'active'` rows are ever returned, and only `status = 'active'` variants are
counted in prices and stock. A product whose **every** variant is still
`inactive` has no price and no stock to show, so it is left out of the
catalogue entirely — not in the products list, not in `featured`, and not
counted in the category product counts either (`ACTIVE_VARIANT_EXISTS` in the
list route). Such a product only renders as “Currently unavailable” when its
exact URL is opened directly.

### `GET /api/public/collections`

Query params (all optional):

| Param         | Meaning                                                     |
| ------------- | ----------------------------------------------------------- |
| `category`    | root category **slug**; `all` or empty means "everything"   |
| `subcategory` | subcategory **slug**; if present it wins over `category`    |
| `search` / `q`| tag-aware search term (see §7)                              |
| `minPrice` / `maxPrice` | keep products with any variant price in the range (see §7) |

Response (`CollectionsResponse`):

- `featured` — up to 8 featured products. **Empty when a scope is applied**, so
  the browse pages don't repeat the landing page's featured strip.
- `categories` — the root category tree. Each root carries `thumbnailUrl`,
  `productCount` (products filed directly on it), `totalProductCount` (distinct
  products across itself and every subcategory — one database count, so a
  product linked to the root and a subcategory is counted once, matching what
  the category page lists), `href` and a `subcategories[]` array where each
  entry has its own `productCount` and `href`.
- `products` — the scoped (or full) product list, ordered by `p.name ASC`
  (when a search term is present, results are re-ranked by score instead, §7).
- `totalProducts` — size of the **whole** catalogue, not the current scope.
- `priceRange`, `filterRange`, `query` — search metadata, described in §7.
- `scope` — `null` for the unscoped call; otherwise `{ type, name, slug, found }`.
  `found: false` is how the browse page knows to show "Category not found".

Each `CollectionProduct` carries `priceFrom` / `priceTo` (min/max across active
variants), the display variant's `compareAtPrice`, summed `totalStock`, one
cover `imageUrl`, `imageUrls` (every photo of the display variant, used by the
card's hover gallery — falling back to photos of the product's other complete
variants and then the product's legacy `variant_image` column), its
`category` / `subcategory` refs and the ready-made `href`.

Thumbnail / gallery preference: photos of the **display variant** first, then
other complete variants' photos, then the legacy `variant_image` column (never
product-level `entity_type = 'product'` photos).

### `GET /api/public/collections/product?code=…&variant=…`

`code` accepts the product code, the slug, or the raw id (first match wins).
`variant` is optional and accepts a variant **SKU** (or its raw id) — it picks
which variant's data comes back. Missing/over-long code → `400`, unknown
product → `404`. An unknown or inactive `variant` does **not** 404: it falls
back to the default variant so an old share link still opens the product.
`buyable=1` (sent by the collection card's Add to Cart) picks only a version
that can be bought now; see the resolution rules below.

Only **one variant** is loaded per request. The response has three parts:

- `product` (`CollectionProductDetail`) — the product-level shell that is the
  same whichever variant is open: name, brief/description, `options` and their
  values, category refs, `processingTime`, `deliveryCharges`, `features`,
  `careInstructions`, `giftIncluded` (sorted by `sort_order`), the approved
  `reviews { average, count }` summary, `wishlistCount` (distinct shoppers who
  saved any version of the product), SEO fields, and the product-level photo
  fallback.
- `variant` (`CollectionVariant | null`) — the full row for the resolved SKU:
  price, compare-at, stock (effective/synced count), weight, status, its own
  copy and **its own images** (falling back to the product gallery when it has
  none), plus its `optionValueIds` and its variant-scoped `reviews` summary.
  `null` only when the product has no active variant.
- `variants` (`CollectionVariantRef[]`) — the SKU skeleton of every variant:
  `id`, `sku`, `status` and `optionValueIds`, nothing else. The option chips use
  it to map a combination to a SKU and to grey out combinations that would leave
  no active variant.

Variant resolution (non-buyable): a matching SKU/id that is active wins.
Otherwise the featured active variant, then the first active variant (oldest
first, even with its stock hidden). A product with no active variant gets
`variant: null`. With `buyable=1` only a version that can be bought now is
picked: the requested one if it qualifies, else the first buyable one sorted
plainest-pack-first, else `variant: null`.

On first load the server already resolved the variant (`resolveProductRoute` →
`loadProductDetail`) and passed it as `initialData`; the client does not fetch
on mount. Changing an option does not swap data client-side either — the page
resolves the matching SKU, rewrites the URL path to it, and requests that
variant from this endpoint.

### Tables touched

`products`, `product_variants`, `product_options`, `product_option_values`,
`variant_option_values`, `product_categories`, `categories` (self-joined for the
parent name/slug), `product_features`, `product_care_instructions`,
`product_gift_included`, `product_reviews`, `imagekit_files`.

Images always come from `imagekit_files` with `entity_type = 'product'` (product
fallback gallery) or `entity_type = 'product_variant'` +
`file_purpose = 'product_variant_image'`, ordered by `sort_order`.

---

## 3. UI/UX structure

### 3.1 `/collections` — the landing page

Reading order is deliberate: **Featured carousel → Categories carousel → Search
+ all products grid**. The full layout, card ramps and empty-state rules live in
§8; in short:

1. **Header** — eyebrow + title, a divider, then nothing else (no stat pills).
2. **Featured** — Embla carousel of `CollectionCard`s with prev/next controls;
   the whole section is skipped when `featured` is empty.
3. **Categories** — Embla carousel of `CategoryCard` tiles (using
   `thumbnailUrl`), ending with a dashed **All categories** tile linking to
   `/categories`; skipped when no category has products.
4. **Search + all products** — the search field pushes to `/search?q=<term>`
   (it does not filter client-side); below it the products render as a
   square-card grid with an `IntersectionObserver` that reveals the next batch
   of 8.

Empty states hide the block rather than fill it with an apology (table in §8).
The whole page is inside `PageWrapper variant="hero"` with soft rose accents,
per the shared UI/UX doc. Copy on this page talks to a shopper only — the words
"studio", "manager" and "admin" never appear on a public surface.

### 3.2 `/collections/[category]` and `/[subcategory]` — browse

1. **Breadcrumb** — Home › Collections › (root category when a subcategory is
   open) › current scope.
2. **Header** — eyebrow "Category" or "Subcategory", the scope name as the
   `h1`, one orienting line. If the slug doesn't exist (`scope.found === false`)
   the title becomes "Category not found" and the copy says so.
3. **Scope chips** — "All {Category}" plus every subcategory of the root,
   each with its product count. The active chip is rose-tinted; clicking moves
   between the category page and its subcategory pages without a detour.
4. **Product grid** — same `CollectionCard` as the landing page, with a
   "N products" line and a link back to all collections. Empty, error and
   loading states are explicit (`CustomLoader`, inline error banner, dashed
   empty card with a CTA).

A category page shows everything in that category **including** its
subcategories' products; a subcategory page shows only its own.

### 3.3 `/collections/{category}/{subcategory}/{baseSlug}[/{variantCode}]` — single product

The same `CollectionProduct` renders both the base product page (`[baseSlug]`)
and the variant page (`[baseSlug]/[variantCode]`). Both are server-rendered with
the product/variant data already loaded; opening any variant URL shows that
variant, and opening the base URL shows the default variant and immediately
rewrites the address bar to include that variant's SKU.

Amazon-style reading order, all of it top-to-bottom in one column:

1. **Breadcrumb** — Home › Collections › Category › Subcategory › product name.
2. **Two-column block** (stacks on mobile):
   - **Gallery** — square 1:1 panel on a rose/amber gradient (photos are
     uploaded 1:1, so the slider never crops), the selected variant's
     photos, a discount badge top-left when `compareAtPrice > price`, previous /
     next arrows and a `current / total` counter when there is more than one
     photo, and a thumbnail strip underneath. Clicking the photo or the `⤢`
     button opens the **full-screen `PhotoViewer`** (white canvas, arrows, swipe,
     arrow keys, Esc, thumbnails); it shares the same index, so closing returns
     you to the photo you were on.
   - **Details** — category · subcategory eyebrow, product name as the `h1`,
     share button and wishlist heart top-right (the heart is omitted while sold
     out — see §10), **star row directly under the title** (average + review
     count, or "No reviews yet", vertically centred with the stars), a compact
     wishlist count chip below the stars when `wishlistCount > 0`, featured
     pill, short description, price with strikethrough compare-at and "Save X%",
     then the availability badge — which appears **only when it has something
     to warn about**.
3. **Availability wording** (only stock counts are public). The badge is
   urgency-only: a well-stocked piece renders no pill at all (the row keeps
   just the featured pill, or disappears), so "In stock" is never printed.

   | Stock                               | Badge                                                                         |
   | ----------------------------------- | ----------------------------------------------------------------------------- |
   | ≥ 15 (or unknown/hidden count)      | none — a normally stocked piece shows no availability pill                    |
   | 10 – 14                             | `Only 12 left in stock!`                                                     |
   | 5 – 9                               | `Only a few left in stock!`                                                  |
   | 1 – 4                               | `Low stock! Hurry up!`                                                        |
   | 0                                   | `Out of stock`                                                                |
   | no active variant (`variant: null`) | `Currently unavailable`                                                       |
   | `hide_stock = 1`                    | `Out of stock` (the API sends `stock: 0`, the real count stays in the studio) |

   The default pick is `featured active → first active variant (oldest first)`,
   so a product whose only active version is marked
   "show as out of stock" opens on it and reads `Out of stock`. A switched-off
   (inactive) variant is **never served**: a path segment or `?variant=` naming
   one falls back to the live default, and a product with no active variant
   comes back as `variant: null`. Hidden stock is likewise left out of the
   collection cards' `totalStock`.

4. **Options** — one row per `product_option`, chips per value, the selected one
   rose-tinted with a ring. Only a version still on sale can be picked: a value
   whose only variants are switched off stays struck through and disabled, and
   its data is never requested. A sold-out (or stock-hidden) **active** variant
   stays selectable — the page then reads `Out of stock`. Picking a value resolves
   that combination's SKU, rewrites the URL path to that SKU (dropping any
   `?variant=`) and fetches the variant again, so image, price, stock,
   description and availability all come from the backend (the panel dims and is
   `aria-busy` while it loads).
5. **Two small info pills** — processing time and the variant name, when present.
6. **About this item** — fixed heading (`aboutItem`); the selected variant's
   values sit as a small muted label on the right. The variant's own description
   wins over the product's, `whitespace-pre-line` keeps the author's line breaks,
   and the variant SKU appears as a quiet `Product ID: …` line after the text (no
   code/SKU anywhere else on the page).
7. **Product Features → Product Care Instructions → Gift Includes** — stacked
   full-width cards, each a checked list, each omitted entirely when empty.
8. **Specifications** — two-column `<dl>`: option name(s) + selected values,
   Category, Subcategory (separate rows), Weight in grams, Dimensions
   (L × W × H, when the product has dimensions), Processing time and Delivery
   charges. Every missing value renders an em dash (`—`), never a blank.
   Processing time is the **variant's own** value (`processing_time`), falling
   back to the base product's; delivery charges are the variant's own
   `delivery_charges`, falling back to the product's (see README_PRODUCT_STUDIO.md
   and README_MANAGER_ORDERS.md for the variant-level delivery charge rules).

   The quantity stepper starts at the variant's `min_order_qty` (1 when unset)
   and stops at `max_order_qty` — or at `MAX_CART_QUANTITY` (100) when no maximum
   is set. Stock never bounds it: with 10 in stock a shopper can still pick 20, and
   the maker approves the order before payment. A one-line hint under the stepper
   states the minimum and maximum when either is set; the existing 99-piece bulk
   note is unchanged.

9. **Reviews** — variant-scoped: the average, rating breakdown and paginated
   approved reviews for the version on screen, then the composer. Only
   `is_hidden = 0` rows are public. Signed-in shoppers who have not reviewed the
   version get the form (5 stars by default, optional title/comment and one
   photo); the submitted row is stored hidden and answered with the fixed
   24-hour moderation message. A shopper may review each version once. The row also
   stores `verified_purchase`, stamped at submission time when the reviewer has a
   non-cancelled, non-rejected order containing that version. `/admin/reviews` shows it as a chip
   and it never blocks a review from being written (`20261207112927391_review_verified_purchase.sql`).
10. **Footer strip** — "Back to {category}" and "All collections".

The server renders the product directly; `[baseSlug]/loading.tsx` covers the
route-level wait with `CustomLoader`; a 404 (unknown product, or a `[variantCode]`
that is not an active variant) shows "This product does not exist or is no longer
available." with a way back; any other failure shows a retry-free friendly
message and the same escape link.

### 3.4 `CollectionCard`

One card, reused by the landing page, category/subcategory grids, search and the
`/collections` grid — sized to match the category tile so grids stay dense: same
`1rem` radius, compact padding (`p-2.5 sm:p-3`), small title (`text-xs sm:text-sm`,
clamped), one-line blurb, small star row, compact price and a small **Add to Cart**
button. The square photo area is a `HoverSlideGallery` over the product's
`imageUrls` (hover/focus slides through the display variant's photos) with a
photo spinner until the image loads (or a flower placeholder when there are no
photos), and a **Best seller** pill driven by `isFeatured`. When the display
variant has a compare-at price above the displayed price, the footer also shows
the struck-through compare-at and a percent-off chip. The footer is **Add to Cart**
only while something can be bought (`totalStock > 0` and a displayed price);
otherwise it is a plain, non-clickable **Out of stock** chip — a button whose
only outcome is "not available" is not offered. A card-wide link sits underneath
the buttons, so the whole card still opens the product, and the code/SKU is never
shown here. There is no heart on the card.

Add to Cart requests the product with `buyable=1` and adds the version it gets
back, so the card never adds the page's default version when that one is sold
out and another version is in stock. A guest's 401 is turned into the product
page's `?variant=<sku>&addCart=<variantId>&qty=1` login round-trip so the item is
added right after signing in.

### 3.5 `ProductReviews` and `ReviewForm`

The section is keyed by the open variant, so switching version remounts it and
never leaves the previous version's reviews on screen. It reads
`GET /api/public/reviews?variantId=…` and renders the summary, the five rating
buckets, approved review cards and "load more" pagination. Signed-out shoppers
see a `/login?callbackUrl=…` link that returns them to the same variant after
signing in; a shopper who already reviewed the variant sees the
"already reviewed" note instead of the form. The composer sends
`multipart/form-data` to `POST /api/user/review-submit`, validates one image
(≤ 15 MB, not SVG) client-side, and shows the exact acknowledgement line:
"Your review has been submitted, it'll appear on the product page in less than
24 hours, thank you for your support".

Root averages and counts are shared with the cards through `formatRating()`,
which trims to at most two decimals (`4.6666 → "4.67"`, `4.5 → "4.5"`, no
reviews → `"0"`).

### 3.6 `PhotoViewer`

Shared full-screen viewer used by the storefront gallery and the manager's
`MediaGallery`. Props: `open`, `onClose`, `images`, `index`, `onIndexChange`,
`title`. It portals to `document.body` (so sticky page chrome such as the z-40
navbar can't cover it), locks body scroll, wires ArrowLeft/ArrowRight/Escape,
handles horizontal swipe for touch, and keeps a thumbnail strip at the bottom.

---

## 4. Conventions this area follows

- `PageWrapper` is the outermost wrapper of every page here (`variant="hero"`,
  `position="fixed"`), plus `SectionDivider` / `SectionEyebrow` and the
  `mx-auto max-w-7xl px-4 sm:px-6` rhythm from the landing page.
- `CustomLoader` only — no bespoke spinners or skeletons.
- Cards/panels: `rounded-2xl sm:rounded-3xl`, `border-rose-100 bg-white/85
backdrop-blur-sm`, rose accents (`rose-500/600`, `rose-50`), stone text.
- Prices always go through `formatCurrency()`.
- Images are `<Image />` from `next/image` (`fill` inside a `relative` box,
  with `sizes`); internal links are `<Link />`. See `README_GENERIC_PROJECT_INSTRUCTIONS.md`.
- Errors are human sentences rendered as-is; the API never leaks SQL or stack
  details to the storefront.

---

## 6. Display rules the card/listing data follows

The collection cards, the browse grids and the search results always show a
**base product** — never a raw variant name — but they borrow one variant's
commercial data so the card matches what the shopper can actually buy:

| Field               | Source                                                                                                                                                                                                       |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Name                | base product name                                                                                                                                                                                            |
| Brief / description | base product copy                                                                                                                                                                                            |
| Reviews / stars     | every approved review of the product, all variants combined (`{ average, count }`)                                                                                                                           |
| Thumbnail / `imageUrls` | photos of the **display variant** (see below), in `sort_order`; fallback: photos of the product's other complete variants (never product-level photos)                                                     |
| Price / compare-at  | the **display variant**'s own price and compare-at price                                                                                                                                                     |
| Price range         | `priceFrom` / `priceTo` are the **lowest and highest** price across the product's active variants, so a "Set of 3" that costs more than a single clip shows as a range instead of pretending to be one price |

The **display variant** is the version the product page will open on, so the
card and the page never quote different numbers: the featured active variant
first, otherwise the oldest active variant (`v.is_featured DESC, v.created_at
ASC, v.id ASC`) — both restricted to **complete** variants (one active value of
every active option) via the shared `COMPLETE_VARIANT` SQL twin of
`isCompleteVariant()`. `loadProductDetail` uses the same order for its default
pick, and the landing strip (`landingProducts.util.ts`) mirrors it. The only
place the "plainest pack" ordering (all values are each option's first value)
still wins is `buyable=1`, where sold-out or hidden-stock defaults are skipped.
Each product's `reviews` aggregate is returned across every approved review of
the product (all variants combined).

## 7. Tag-aware search

`GET /api/public/collections` accepts:

| Param                      | Meaning                                                                                  |
| -------------------------- | ---------------------------------------------------------------------------------------- |
| `search` (or `q`)          | matches name, slug, code, brief description, base-product tags and variant-specific tags |
| `minPrice` / `maxPrice`    | keeps a product when **any** of its variant prices falls inside the range (so a ₹299 – ₹799 bouquet answers a ₹500 – ₹799 search) — sent by the search page, never applied client-side |
| `category` / `subcategory` | unchanged scope filters                                                                  |

The response also carries `priceRange` (catalogue-wide active-variant min/max)
and `filterRange` — the **lowest `priceFrom` and highest `priceTo`** among the
matched products, i.e. the cheapest version and the dearest version the results
can show, measured **before** `minPrice` / `maxPrice` were applied and `null`
when nothing matched — plus `query` (the term served). It is never the cheapest
variant of the dearest product: a rose bouquet with ₹299 / ₹499 / ₹799 packs puts
the maximum at ₹799, not ₹299. The search page draws its slider from `filterRange`, so
narrowing the range never shrinks the track under the thumb; every price edit is
debounced 1.5 s and re-fetched from this endpoint. Ranking is strict, so a weak
tag match never outranks a name match:

1. exact product name (100) · 2. name prefix (80) · 3. name contains (60) ·
4. exact tag (50) · 5. tag contains (40) · 6. slug/code (30) · 7. description (20).
Zero-score products are dropped and the rest are sorted by score.

Tags are never returned on the public product page — they only improve
discovery.

## 8. `/collections` landing layout

1. **Featured products** — a full-width panel with a large heading and an
   Embla carousel (`embla-carousel-react`, `{ dragFree: true }`) of square
   product cards, plus previous/next controls.
2. **Categories** — an Embla carousel of the shared
   `CategoryCard` (`src/app/(components)/Pages/CategoryCard.tsx`) tiles using
   each root category's `thumbnailUrl` (featured variant first, then the first
   variant photo of a product in that category), with the total product count
   and its subcategory chips; prev/next controls show when there are more than
   two categories. The rail ends with a dashed **All categories** tile that
   opens `/categories`, so the categories-only page is one quiet click from the
   landing page instead of a loud button.
3. **Search + all products** — the search field pushes to
   `/search?q=<term>`; below it the products render as a square-card grid —
   **2 per row on mobile (1 below 360px), 3 from `sm`, 4 from `lg`, 5 from
   `xl`** (`max-[359px]:grid-cols-1 grid-cols-2 sm:grid-cols-3 lg:grid-cols-4
xl:grid-cols-5`) — and the next batch of 8 is revealed by an
   `IntersectionObserver` sentinel well before the shopper reaches the bottom,
   so scrolling never waits. The Featured carousel shows the same compact card
   at `basis-[47%] sm:basis-1/3 lg:basis-1/4 xl:basis-1/5` per slide.

### Empty states — hide the block, do not fill it with an apology

A section that has nothing to show is not rendered at all: no placeholder card,
no "nothing here yet" note, and no `SectionDivider` left behind to float in
space.

| Situation                                                                      | What renders                                                                                                                                                                                                        |
| ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `featured.length === 0`                                                        | The whole **Featured** section (heading, controls, divider) is skipped.                                                                                                                                             |
| No categories, or categories exist but every one has `totalProductCount === 0` | The whole **Categories** section is skipped — `categories` is filtered to `totalProductCount > 0` before rendering.                                                                                                 |
| `products.length === 0`                                                        | The search field stays, followed by a single centred card: "No products yet" + a shopper-facing line ("Our shelves are being restocked — new handmade pieces will show up here soon."). No internal/studio wording. |

The dividers between sections are conditional for the same reason: the
Featured→Categories divider only renders when _both_ sections do, and the
Categories→All-products divider only when Categories renders.

## 9. `/search` page

URL-driven: `/search?q=<term>` is the only state, so the back button restores the
query and the page's own bar runs the same 1.5 s countdown ring as the other
public bars. The navbar search is hidden here entirely (desktop and mobile).

Desktop: a sticky **price** filter on the left (two range inputs over the
`filterRange` bounds, plus a reset link while a custom range is set), the result
grid on the right, and a query line above it — `Searched for “X”` with an ✕ that
clears the query and the results, falling back to `Search to show products!`.

Mobile: below the search bar sit the filter chips. **Price** opens a centred
modal (`SearchPriceModal`, white/80 backdrop) with one track and two handles,
the chosen minimum and maximum above it, and Apply; a **Reset Filters** chip
appears right after Price only while a custom range is set, and clears it
immediately. Then a grid of cards — **2 per row (1 below 360px)**, the same
compact `CollectionCard` and the same column ramp as the collections grid (3
from `sm`, 4 from `lg`, 5 from `xl`).

Price is a request parameter, not a client-side cut: writes are debounced 1.5 s,
sent as `minPrice` / `maxPrice`, and the grid dims while the refetch is in
flight. The filter hides itself when the results span a single price.

## 10. Product page interaction rules

- The heading is the **variant** name (`variant.name || product.name`); the
  brief and description come from the variant first, then the base product.
- The old “You are currently viewing: …” block is gone.
- The purchase controls: a quantity stepper (max **100**, or the variant's own
  `max_order_qty` when lower), an Add to Cart button and a square WhatsApp
  button. On **mobile** the stepper shares a row with WhatsApp (stepper
  stretches, WhatsApp at its right) and Add to Cart sits full width below
  both; from `md` up everything shares one row — quantity | Add to Cart |
  WhatsApp (the inner row is flattened with `md:contents` and flex ordering).
  Stepper and WhatsApp are touch-sized on mobile (`h-11`), compact on desktop
  (`h-10 w-9`).
- A **sold-out** version swaps the stepper for the heart, so the mobile row is
  heart | WhatsApp — the two controls split it 50/50 (`flex-1`, icons centred)
  and Add to Cart, reading `Out of stock`, sits full width underneath it. On
  desktop the heart returns to its compact square and the row stays
  heart | Out of stock | WhatsApp.
- Reaching 100 pieces shows: **“Bulk orders above 99 pieces are subject to terms
  and conditions and take longer to deliver.”**
- Option chips: a value whose every matching active variant is sold out keeps
  its chip clickable but prints a small `· sold out` after the label
  (`isChoiceSoldOut`), so the shopper learns it before the buy box explains it.
  A value with no active variant at all stays struck through and disabled.
- The buy box reads the API's computed `stock` for the open version — the
  variant's own count, or the colour's when the pack is only a choice. See
     `README_PRODUCT_STUDIO.md` → _Stock lives on the version_.
- The collection card's add-to-cart asks for `?buyable=1`, which makes the API
  land on a version that can be bought right now (plainest pack first) instead
  of one the cart would refuse.

- The WhatsApp message is prefilled:
  `Hello, crafti nagma. I am interest in this product of yours!` + product name
  - product ID (the variant SKU).

---

## 5. Known gaps

- **Old product codes are not backfilled.** Products created before the
  `{PREFIX}-P{YY}00-{last4}` scheme still carry their original code (e.g.
  `TEST-01M7`). Storefront URLs no longer use the product code — they use the
  product slug and variant SKU — but the code still feeds new variant SKUs. New
  products and new variant SKUs are generated by
  `src/utils/Formator/productIdentity.util.ts`.
- **Product code prefixes are random, not positional.** The `PREFIX` part of a
  product code / variant SKU is not derived from the first letters of the name:
  `randomProductCodePrefix(name)` picks four random distinct alphanumeric
  characters from the whole name (skipping spaces/punctuation, never repeating the
  same letter), uppercased, and pads with `X` when the name has fewer than four
  distinct letters. It is drawn **once** when the product is created; every later
  SKU reads the prefix back from the stored code (`productCodePrefix(code)`), so
  renaming a product or regenerating variants never moves existing SKUs. The same
  name can therefore produce different prefixes on different creations (e.g.
  `CHARGER COVER` may give `AGE-...` instead of `CHAR-...`).
- Reviews are moderated after the fact: every submission is hidden until an
  admin ticks it in `/admin/reviews`, so a just-submitted review never appears on
  the product page immediately. Deletion removes the review and its one photo.
