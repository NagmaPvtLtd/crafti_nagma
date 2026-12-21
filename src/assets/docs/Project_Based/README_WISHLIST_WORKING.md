# Wishlist - how it works

> The runtime walkthrough: what the wishlist does, request by request.
> `README_WISHLIST_PLAN.md` explains why the design is shaped this way. Runtime paths
> are exercised manually by the owner against a real database; the static gate is
> `npx tsc --noEmit`, `npx eslint` and `npm run i18n:check`.

One sentence: a signed-in shopper saves **product variants**, sees them as cards on
`/dashboard/wishlist`, and the only place they can save one is the **product page**.

## 1. The shape of the feature

| Rule | Value |
|---|---|
| Unit of saving | one `product_variants` row - two versions of a product are two rows and two cards |
| Cap | 25 rows per shopper (`MAX_WISHLIST_ITEMS`) |
| Guests | sent to `/login?callbackUrl=<path + query>` and must tap again; nothing is written for them |
| Where the heart lives | the product page only (`CollectionProduct.tsx`: the detail header, or the buy row in place of the stepper when sold out - never both) |
| Collection cards | no heart at all - the catalogue payload carries no wishlist data |
| Deleting | a real `DELETE`. A variant is hard-deleted only after the manager reviews its impact and only while no linked order is in progress; saved rows for that variant are removed with it |
| Availability | computed on every read, never stored |
| Counts | public product page: compact, hidden at 0. Wishlist page: none. Studio + `/manager/wishlist-trend`: exact |

## 2. The table

`src/lib/Database/Migrations/20261129094512000_wishlist_items.sql`, mirrored in
`LATEST_SCHEMA.sql`. Migrations run automatically at startup - adding the file is the
whole deployment step.

```sql
CREATE TABLE wishlist_items (
    id CHAR(40) NOT NULL PRIMARY KEY,
    user_id CHAR(40) NOT NULL,
    variant_id CHAR(40) NOT NULL,
    moved_to_cart_at DATETIME DEFAULT NULL,
    created_at DATETIME NOT NULL,
    updated_at DATETIME DEFAULT NULL,
    UNIQUE KEY uq_wishlist_user_variant (user_id, variant_id),
    KEY idx_wishlist_user_created (user_id, created_at),
    KEY idx_wishlist_variant (variant_id),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (variant_id) REFERENCES product_variants(id) ON DELETE CASCADE
);
```

Why it looks like this:

- **No `product_id`.** It is derivable from the variant, so it cannot drift.
- **`UNIQUE (user_id, variant_id)` is the race guard**, not a nicety. `ER_DUP_ENTRY`
  becomes `409 ALREADY_SAVED`; it must never surface as a 500.
- **No `wishlists` parent table.** Rows have no lifecycle of their own, so a parent
  would add a join and a resolve-or-create race for nothing.
- **`moved_to_cart_at`** is the only conversion signal. Moving a piece to the cart does
  **not** remove the row, so the column is what tells you it happened. It means **last
  moved**, not **moved once**: every later move rewrites it, so shopping for the same
  piece twice keeps both dates honest instead of freezing the first one. It is an audit
  stamp, never a lock - the card decides what to offer from the cart itself.
- **`idx_wishlist_variant`** serves the studio's grouped count and the manager wishlist trend;
  `idx_wishlist_user_created` serves the list and the ids call.

## 3. Saving from the product page

The heart is `<WishlistHeart>` in `src/app/(components)/Pages/CollectionProduct.tsx`,
rendered in the detail header, or in the buy row in place of the quantity stepper when the version is sold out (never both). One toggle drives it.

```
tap
 ├─ status === 'guest'  -> /login?callbackUrl=<current path including the variant SKU>  (no write)
 ├─ status === 'unknown' -> locked (disabled); the heart waits for the ids answer
 └─ status === 'ready'   -> saved ? removeFromWishlist(id) : addToWishlist(id)
```

The store flips the set immediately, then the server settles it:

| Answer | What the store does | What the shopper sees |
|---|---|---|
| 200 | replaces the set with `variantIds` from the payload, broadcasts to other tabs | success toast |
| `409 ALREADY_SAVED` | keeps the filled state, broadcasts | **nothing** - another tab was right too |
| `404 NOT_SAVED` | keeps the empty state, broadcasts | **nothing** |
| 401 | `status = 'guest'`, empty set | redirected to login |
| anything else | rolls the set back | `toast.error` with the server message |

The two silent cases are the point: a stale tab already guessed correctly, so a toast
would be noise. Rolling back instead would leave that tab permanently disagreeing with
the database.

### 3.1 The ids call

`GET /api/user/wishlist/ids` -> `{ ok, variantIds }`. At most 25 ids, `no-store`.

- It never inserts and never touches the catalogue.
- A `401` is a normal state (`guest`), not an error - no console noise, no
  `/api/auth/profile` probe.
- A non-401 failure keeps the last known set, so a flaky network cannot blank the hearts.

## 4. The client store

`src/utils/Wishlist/wishlistStore.ts` (module singleton, `"use client"`), read through
`useWishlist()` in `src/app/(components)/utils/Hooks/useWishlist.ts` with
`useSyncExternalStore`.

```ts
type WishlistStatus = 'unknown' | 'ready' | 'guest';
type WishlistSnapshot = { status: WishlistStatus; variantIds: ReadonlySet<string> };
```

| Guarantee | How |
|---|---|
| no hydration mismatch | `getWishlistServerSnapshot()` returns one frozen object whose set is a module constant |
| no request storm | `inFlight` is shared; `lastFetchAt` + `minAgeMs` skips fresh answers |
| no stale paint after logout | every fetch captures a `generation`; `resetWishlist()` bumps it and late answers are dropped |
| other tabs catch up | `BroadcastChannel('wishlist')` carries only "something changed"; receivers force a refetch |
| hearts survive navigation | the module lives as long as the tab, which is exactly why logout must reset it |

Mutations live here too (`addToWishlist`, `removeFromWishlist`) and return
`{ ok: true, payload } | { ok: false, status, code, error }`, so every caller can branch
on `code` instead of parsing messages.

`NavbarClient.tsx` dispatches `wishlist:reset` before `signOut()`, and the store listens
for that window event. Nothing else needs to know the store exists to clear it.

## 5. The wishlist page

`/dashboard/wishlist` -> thin `page.tsx` -> `Pages/Dashboard/WishlistClient.tsx`.

1. One `GET /api/user/wishlist` on mount. The response seeds both the page and the
   store's id set (`setWishlistIds`), so the next product the shopper opens already
   knows what is saved.
2. Split on `availability`: `available` -> card grid; everything else -> the notice.
3. No filter chips, no sort, **no totals** (a deliberate call - the page never prints a
   number of saved items).
4. Remove (card heart or notice X) goes through `removeFromWishlist`, so every heart in
   the tab clears and other tabs refetch. `404 NOT_SAVED` counts as success; anything
   else restores the row.
5. `Move to cart` POSTs `.../move-to-cart`, keeps the row, and fires `cart:updated` so
   the navbar badge refreshes.

### 5.1 Availability

`wishlistAvailability()` in `src/utils/Wishlist/wishlist.util.ts`, evaluated on every
read in the order a shopper would discover the problem:

| Product | Variant | Stock | `availability` | Reason shown |
|---|---|---|---|---|
| active | active | visible, > 0 | `available` | - |
| active | active | hidden or 0 | `out_of_stock` | `Out of stock` |
| active | inactive | any | `unavailable` | `This version is no longer available` |
| inactive | any | any | `inactive` | `This piece is no longer available` |

Consequences to keep:

- The list query **must not** filter `status = 'active'`. The notice needs the names of
  disabled pieces.
- Re-enabling a version or a product moves its card back into the grid with no backfill
  and no migration.
- `hide_stock` means "show it as sold out" everywhere, wishlist included.

## 6. Counts, and where they come from

All three read `wishlist_items` directly; none of them is cached in a column.

| Surface | Query | Shape | Display |
|---|---|---|---|
| public product page | `COUNT(DISTINCT wi.user_id)` through every variant of the product | `CollectionProductDetail.wishlistCount` | compact + exact `title`, hidden at 0 |
| studio variant row | `COUNT(*) ... WHERE variant_id IN (?) GROUP BY variant_id` | `ProductVariantSummary.wishlistCount` | exact, rose when active / monochrome when disabled |
| studio header | `COUNT(DISTINCT wi.user_id)` for the product | `ProductDetailStats.wishlistShoppers` | exact, `Wishlisted` stat card |
| `/manager/wishlist-trend` | totals, `COUNT(*)` per bucket, top products / variants | `GET /api/manager/wishlist-trend` | exact everywhere, never `K` |

The distinction that matters: **a variant count is rows (one per shopper), a product
count is distinct shoppers.** They differ for anyone holding two versions, and that is
correct - do not "fix" it by summing the variant chips.

Counts include deactivated accounts on purpose. A save is a save; adding
`JOIN users ... status = 'active'` would quietly under-report demand.

### 6.1 The compact formatter

`src/utils/Formator/formatCompactCount.util.ts` - **public product page only**.

| Input | Output |
|---|---|
| 435 | `435` |
| 1000 | `1.0K` |
| 4500 | `4.5K` |
| 9949 | `9.95K` |
| 9995 | `10K` |
| 12345 | `12K` |
| 999500 | `1.0M` |

Tier selection uses integer comparisons (`n < 9_995`, `n < 999_500`, ...); the
decimal trim keeps at least one decimal (`1.0K`). Never call it on the studio, the
wishlist page or the trend report.

## 7. Endpoints

| Endpoint | Body | Success | Errors |
|---|---|---|---|
| `GET /api/user/wishlist/ids` | - | `{ ok, variantIds }` | 401, 500 |
| `GET /api/user/wishlist` | - | `{ ok, items, summary, variantIds }` | 401, 500 |
| `POST /api/user/wishlist` | `{ variantId }` | the whole list | 400 validation details (no code) / `WISHLIST_FULL`, 401, 404 `VARIANT_NOT_FOUND` / `PRODUCT_UNAVAILABLE`, 409 `ALREADY_SAVED`, 500 |
| `DELETE /api/user/wishlist/[variantId]` | - | the whole list | 400 validation details (no code), 401, 404 `NOT_SAVED`, 500 |
| `DELETE /api/user/wishlist` | - | the empty list | 401, 500 |
| `POST /api/user/wishlist/[variantId]/move-to-cart` | - | the whole list, row kept, `alreadyInCart` when nothing was added | 400 `MIN_ORDER` / `MAX_ORDER`, 401, 404 `NOT_SAVED`, 409 `PRODUCT_UNAVAILABLE` / `OUT_OF_STOCK`, 500 `CART_UNAVAILABLE` / `INTERNAL` |
| `GET /api/manager/wishlist-trend?range=` | - | `{ ok, generatedAt, range, summary, trend, topProducts, topVariants }` (summary includes `savesInRange`) | 401, 403, 500 |

Every user response is `Cache-Control: no-store`. User error bodies are `{ error, code }`
(`apiError()` in `src/utils/Api/apiResponse.util.ts`), except schema validation which
returns `{ error, details }` without a `code`. The manager trend 500 returns `{ error }`
only and guard 403s return `{ error: "Forbidden" }`. Clients branch on `code`, never on
message text.

The report lives entirely under `/manager`: the page is `/manager/wishlist-trend` (the nav
link in `MANAGER_LINKS`) and the API is `/api/manager/wishlist-trend` with `requireManager()`.
That guard is rank-based (`customer` 10 < `manager` 20 < `admin` 30 < `super_admin` 40), so
admins and super admins open the same page and the same handler - there is no admin-only
copy of either, and none is needed.

### 7.1 Why POST locks the shopper

```sql
SELECT id FROM users WHERE id = ? FOR UPDATE;  -- serialises this shopper's saves
```

Without it, two parallel saves can both see 24 rows and both insert, ending at 26.
With it, the second request waits, then sees 25 and answers `400 WISHLIST_FULL`. The
existing-row check runs **before** the count, so a re-save on a full list reports
`409 ALREADY_SAVED`, never "full".

## 8. Files

| Layer | Files |
|---|---|
| Data | `lib/Database/Migrations/20261129094512000_wishlist_items.sql`, `lib/Database/Dump/LATEST_SCHEMA.sql` |
| Types | `types/Wishlist.types.ts`, `types/Collection.types.ts` (`wishlistCount`), `utils/zod/wishlist/wishlist.zod.ts`, `utils/zod/product/manager.productDetail.zod.ts` |
| Logic | `utils/Wishlist/wishlist.util.ts` (read + availability + counts), `utils/Wishlist/wishlistLimit.util.ts`, `utils/Wishlist/wishlistStore.ts`, `utils/Product/productHref.util.ts`, `utils/Formator/formatCompactCount.util.ts` |
| Cart reuse | `utils/Cart/cart.util.ts` (`addVariantToCart`), `api/user/cart/items/route.ts` (now calls it) |
| User API | `api/user/wishlist/{route,ids/route,[variantId]/route,[variantId]/move-to-cart/route}.ts` |
| Staff API | `api/manager/product-studio/[id]/route.ts`, `api/manager/wishlist-trend/route.ts` (uses `utils/AdminRange/adminTrend.util.ts`) |
| UI | `Pages/CollectionProduct.tsx` (heart + count), `Pages/Dashboard/WishlistClient.tsx`, `Pages/Manager/ProductDetailClient.tsx` (chip + header), `Pages/Admin/WishlistTrendClient.tsx`, `utils/Hooks/useWishlist.ts`, `Navbar/NavbarClient.tsx` |

## 9. Rules a future change must not break

1. A row is a **variant**. Never dedupe by product id, and never let one card represent
   two versions.
2. **No heart on collection cards.** The catalogue payload stays free of per-user data.
3. The duplicate check runs before the cap check.
4. `409 ALREADY_SAVED` / `404 NOT_SAVED` keep the optimistic state; every other failure
   rolls it back.
5. The heart is locked while `status === 'unknown'` and while a write is in flight.
6. Guests are redirected with `callbackUrl`; nothing is written for them and no
   auto-save exists.
7. Availability is read-time. Never persist it.
8. Move to cart keeps the row and stamps `moved_to_cart_at` on every move - it is the
   **last** move, never a one-shot lock. A row already in the cart changes nothing and
   answers `alreadyInCart: true`; the card reads `inCartQuantity`, never the stamp.
9. Exact numbers on every staff surface, compact only on the public product page, and
   **no number at all** on the wishlist page.
10. The studio chip is a `<span>`: the whole variant row is a `Link`, and a nested
    button would be invalid HTML and would steal the tap target.
11. A deleted variant takes its `wishlist_items` rows with it (the delete path
    removes them explicitly and the FK cascade is the backstop). Do not turn a
    vanished variant into an `unavailable` row - there is nothing left to restore.

## 10. Extending it

- **A manager-facing shopper list** (who saved this version): there is a
  `// TODO(wishlist)` in `VariantRow` (`ProductDetailClient.tsx`). It needs its own
  endpoint under `/api/manager`, a privacy decision and
  a dated copy line - do not bolt it onto the product detail payload.
- **A restock or price-drop notice**: the data is already there (`variant_id` -> stock
  and price). Add a read-only report first; do not write to `wishlist_items` from a job.
- **A conversion report**: `moved_to_cart_at` is populated (last move per row) and unused
  so far; because it is rewritten, it counts rows moved at least once in the window,
  not every move. Sum it per
  bucket with `fetchTrend(pool, { from: 'wishlist_items wi', dateColumn:
  'wi.moved_to_cart_at', valueExpr: 'COUNT(*)', ... })` - but note the existing
  `fetchTrend` filters `>= start`, so `NULL` stamps drop out naturally.
- **New counts**: add them to `wishlist.util.ts` next to the existing two, and keep the
  rows-vs-shoppers distinction in the name.

## 11. Verification

Static gate: `npx tsc --noEmit`, `npx eslint` on the touched files and
`npm run i18n:check`.

Runtime, exercised by the owner against a running database: every HTTP path above,
the optimistic heart under a real 429 from `src/proxy.ts`, `BroadcastChannel` across
two browsers, and the trend chart with real buckets. Report those as manually tested or
not tested - the type-checker proves none of them.
