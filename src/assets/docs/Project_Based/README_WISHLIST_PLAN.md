# Wishlist - variant-level plan and build prompt

> Status: **implemented** (phases 1-7). Section 13 lists every place the build
> deviated from this plan; `README_WISHLIST_WORKING.md` is the as-built guide.
> Runtime paths were verified statically only (`tsc`, `eslint`, `next typegen`) -
> no request below has been exercised against a live database.
> Hearts live on the **product page only**. Collection cards get no heart at all, so the catalogue payload stays untouched.
> A saved row is one **variant**, not one product.

## 1. What exists today

| Area | Where | State |
|---|---|---|
| Database | `src/lib/Database/Migrations/`, `LATEST_SCHEMA.sql` | No wishlist table. Runner splits statements and tracks applied files in `migrations`. TiDB rules apply. |
| API | `src/app/api/user/`, `src/app/api/manager/product-studio/` | Cart only for shoppers. The studio detail route already loads every variant. `src/proxy.ts` gates `/api/user` (401 for guests) and rate-limits it. |
| Grid hearts | `src/app/(components)/Pages/CollectionCard.tsx:120` | A stub that probes `/api/auth/profile` and toasts 'Wishlist is coming soon'. **It gets deleted** - see D6. |
| Product hearts | `src/app/(components)/Pages/CollectionProduct.tsx:452` | Same stub, mounted twice (line ~799 and the sticky bar ~924). This becomes the only heart. |
| Page | `src/app/dashboard/wishlist/page.tsx` + `src/app/(components)/Pages/Dashboard/WishlistClient.tsx` | Thin route, 374-line shell with `WISHLIST_ITEMS = []`, `all / in-stock / out-of-stock` chips, an empty state, and local stubs that only toast. |
| Studio variants | `src/app/(components)/Pages/Manager/ProductDetailClient.tsx:742` (`VariantRow`) | One row component renders both 'Active variants' (line 670) and 'Disabled variants' (line 678). Every row is a `Link`. Type `ProductVariantSummary` in `src/utils/zod/product/manager.productDetail.zod.ts:346`. |
| Navigation | `src/app/(components)/Navbar/navLinks.ts:43` | `/dashboard/wishlist` (customer) and, at line 65, `/manager/wishlist-trend` (staff). |
| Reuse | `src/utils/Cart/cart.util.ts`, `src/app/api/public/collections/route.ts:160` | Cart core to extract; the collections route's local `productHref` to extract. |
| Auth | `src/utils/Auth/Auth.requireRole.util.ts:281` | `requireAuth` = customer, plus `requireManager`. No `SessionProvider`, so no client `useSession()`. |

## 2. Decisions

| # | Decision | Why |
|---|---|---|
| D1 | **Variant-level rows.** One row per `(user_id, variant_id)`. Two variants of one product are two rows and two separate cards. | The variant is what has a price, a photo and stock. |
| D2 | No `wishlists` parent table. | Rows have no lifecycle, so a parent only adds a join and a resolve-or-create race. |
| D3 | Hard delete. A mismatch answers **409 `ALREADY_SAVED`** on POST and **404 `NOT_SAVED`** on DELETE, each with a `code`. | Two tabs can disagree; the error is how the stale tab learns the truth. |
| D4 | Guests: the heart goes to `/login?callbackUrl=<path + query>`. After signing in they come back and **tap again**. No auto-save. | Your call, and it deletes a whole consumer component plus its Suspense boundary. |
| D5 | Every response is `{ ok, items, summary, variantIds }`, `Cache-Control: no-store`. | The page never needs a second fetch, and the heart gets the id list for free. |
| D6 | **No heart on collection cards.** The only heart is on the product page, where a variant is selected. The product page fetches `GET /api/user/wishlist/ids` once. | A card shows one version, so a card heart silently picks a variant for the shopper. Removing it means `/api/public/collections` needs **no** change, and the busiest page makes zero wishlist requests. |
| D7 | Move to cart is one server transaction that uses the **saved variant** and reuses the cart's add core. | Variant choice is already made, so there is no guessing and no two-call rollback. |
| D8 | An unavailable saved variant is **not** a card. It moves into a notice listing `Product - Version` with an X to remove it. Availability is computed on every read. | Re-enabling the variant or product brings the card back with no extra code. |
| D9 | The studio shows a **heart + exact count** on every variant row - rose on active rows, **monochrome on disabled rows** - **and a product-level total in the header stat strip**, both from `wishlist_items`. Display-only, with a TODO for a future shopper list. Counts include deactivated accounts. | Tells a manager which versions shoppers are holding, next to the versions themselves. Counts are rows, so they are distinct shoppers; the tone split keeps a retired version legible without competing with a live one. |
| D10 | `wishlist_items.moved_to_cart_at` plus a manager trend endpoint and page. | A conversion signal without an events table. |
| D11 | Out of scope: multiple named lists, sharing, price-drop emails, guest lists, notes, notifications. | Keeps the turn shippable. |
| D12 | **Cap = 25 saved variants** (rows), confirmed: a shopper may hold at most 25 versions in total. Duplicates are checked first, so a re-save never reports full. | Bounds the ids payload, the notice and the page. |
| D13 | **No filter chips** and no sort control on the wishlist page. | Out-of-stock pieces are not cards any more, so the chips would filter nothing. |
| D14 | The **public product page only** shows the wishlist count as a compact heart chip (`435`, `1.0K`, `4.5K`, `9.95K`, `10K`). Product-level distinct shoppers, hidden at `0`. The wishlist page shows **no** count, and the studio plus the trend report show **full numbers**, never `K`. | Social proof where the shopper decides. Product-level so the number does not jump when the version changes. Staff need exact counts to act on. |

### 2.1 Why the heart moved

Opening the product is where the version choice lives: the page already tracks the selected variant through `?variant=<sku>` (line 175) and rewrites it on selection (line 508). A card has no such choice, so any heart there would have to guess - and a guessed variant is a wrong row in the database.

Two consequences worth stating:

- Discovery is one step longer. The shopper opens a piece to save it. The nav link is the other entry point.
- `CollectionCard.tsx` loses the button, `handleHeart`, the `hearting` state and the `Heart` import (`Loader2` stays - it is used at line 299).

### 2.2 How the product-page heart knows

1. On mount, `useWishlist()` calls `GET /api/user/wishlist/ids` -> `{ ok, variantIds }`. One request per product page, deduped, at most 25 ids.
2. A 401 is cached as `guest` with an empty set - no `/api/auth/profile` probe, no console noise.
3. The heart renders in the main panel and, when sold out, in the sticky bar (in place of the stepper), so state lives in one module store read through `useSyncExternalStore`; switching variant re-renders both instantly.
4. Three states: `unknown` -> `ready` | `guest`. The button is **locked** (muted, `aria-busy`, `cursor-not-allowed`, no pointer events) while `unknown`, while a toggle is in flight, and while the product itself is still resolving. A saved heart never flashes empty and no tap can race the fetch. A stable `getServerSnapshot` is mandatory or hydration mismatches.
5. The heart follows the selected variant. Out-of-stock active variants can be saved - that is the point of a wishlist. Inactive variants get a disabled heart, since the API answers `PRODUCT_UNAVAILABLE`.
6. Toggle verb follows this tab's state: unsaved -> `POST`, saved -> `DELETE`. The server is the tie-breaker: `409 ALREADY_SAVED` keeps the heart filled and `404 NOT_SAVED` keeps it empty, both **without a toast** - the optimistic state was already right, and a second tab learning that it agrees is not an error. Every other failure rolls the set back. The store then broadcasts `wishlist:changed`, so the other tabs refetch rather than trusting a message body.
7. `BroadcastChannel('wishlist')` plus a focus refetch (older than 60s) keep the stale window small; they are best effort, the error is the authority.
8. Both sign-out buttons in `NavbarClient.tsx` (lines 256 and 408) dispatch `wishlist:reset` before `signOut({ callbackUrl: '/' })`, because module state survives client-side navigation.
9. Rejected: a per-product GET per card (the cards no longer have hearts, so this is moot); `saved` inside `/api/public/collections` or the public product endpoint (turns a cacheable payload into per-user data and risks cross-shopper leaks); localStorage or a cookie of ids (stale, and a cookie is untrusted server-side).

### 2.3 Login round-trip

`router.push('/login?callbackUrl=' + encodeURIComponent(pathname + search))`, so the shopper returns to the same product **and the same version**. The document reloads, the store fetches with the new cookie, and they tap the heart again. Nothing is written on behalf of a guest, and no component has to strip a query param afterwards.

### 2.4 Public wishlist count

The product page shows social proof under the rating: a heart chip with the compact count, placed right after `ReviewStars` (`CollectionProduct.tsx:812`).

- The number arrives with the product payload (`CollectionProductDetail.wishlistCount`), so there is no extra request and no late flash.
- **Product-level, not per variant.** The count must not jump when the shopper switches version.
- **Distinct shoppers:** `COUNT(DISTINCT wi.user_id)` joined through every variant of the product. Someone holding two versions counts once. Inactive variants still contribute - the saves are real, and the public number should not drop when a manager disables a version.
- **Hidden entirely at `0`.** No `0 saved` negative social proof and no empty chip.
- The compact number is visible; the exact one sits in `title` and `aria-label` (`4,532 people saved this`). The heart icon is `aria-hidden`.
- **Scope of the compact format:** this page only. The wishlist page shows no count at all, and the studio and `/manager/wishlist-trend` show full numbers (`4,532`), because staff act on exact figures.

Formatting: new `src/utils/Formator/formatCompactCount.util.ts`, next to `formatCurrency.util.ts` and `formatDateTime.util.ts` (no compact formatter exists yet).

| Input | Output | Rule |
|---|---|---|
| 10 / 100 / 435 | `10` / `100` / `435` | below 1,000, exact |
| 1,000 | `1.0K` | 1K-9.99K: up to two decimals, trailing zeros trimmed, at least one decimal kept |
| 4,500 | `4.5K` | same rule |
| 9,949 | `9.95K` | same rule |
| 9,995 | `10K` | rounds to 10, so it rolls into the integer tier |
| 10,000 / 12,345 | `10K` / `12K` | 10K-999.4K: rounded integer |
| 999,500 | `1.0M` | rolls over instead of printing `1000K` |
| 4,532,000 | `4.53M` | M follows the same shape as K |
| 10,000,000 | `10M` | 10M and above: rounded integer |

Implementation notes:

- Choose the tier with integer comparisons (`n < 9_995`, `n < 999_500`, `n < 9_995_000`), never `k < 9.995`. Float noise flips the rollover and prints `9.99K` for 9,995.
- Trim helper: `value.toFixed(2)`, strip trailing zeros, then append `.0` if no decimal point survived. `1.00` -> `1.0`, `4.50` -> `4.5`, `4.53` -> `4.53`.
- In the M branch clamp the value up when it rounds below 1M, so 999,500 prints `1.0M` rather than `0.99M`.
- Clamp `NaN` and negatives to `0`.
- The studio keeps **exact** numbers; this formatter is public-only.

## 3. Data model

New migration `src/lib/Database/Migrations/<timestamp>_wishlist_items.sql`, timestamp sorting after `20261128112945308`.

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

- No `product_id` column: it is derived from the variant, so it cannot drift.
- `UNIQUE (user_id, variant_id)` is the race guard; `ER_DUP_ENTRY` becomes 409, never 500.
- `idx_wishlist_variant` serves the studio counts (grouped count by variant) and the trend report.
- The studio can now hard-delete a variant after a two-step impact review, and only while no linked order is in progress. The delete path removes these rows explicitly; the cascade is the backstop. The wishlist never has to handle a vanished variant: `unavailable` still means 'switched off', while a deleted variant simply has no row.
- New table, so FKs go inline in `CREATE TABLE` (the initial schema does the same). TiDB still forbids FKs in `ALTER`.
- Mirror the final table into `src/lib/Database/Dump/LATEST_SCHEMA.sql`.

## 4. API

Folder `src/app/api/user/wishlist/**`. Every handler calls `requireAuth({ label: '<METHOD> <path>' })`, reads with `getPool()`, and releases in `finally`. `ids` beats `[variantId]` because Next gives static segments precedence, and a ULID can never be `ids`.

| Endpoint | Success | Errors |
|---|---|---|
| `GET /api/user/wishlist/ids` | 200 `{ ok, variantIds }` | 401 (guest, treated as empty), 500 |
| `GET /api/user/wishlist` | 200 `{ ok, items, summary, variantIds }` | 401, 500 |
| `POST /api/user/wishlist` body `{ variantId }` | 200 `{ ok, items, summary, variantIds }` | 400 `VALIDATION` / `WISHLIST_FULL`; 404 `PRODUCT_UNAVAILABLE`; 409 `ALREADY_SAVED` |
| `DELETE /api/user/wishlist/[variantId]` | 200 `{ ok, items, summary, variantIds }` | 400 bad id; 404 `NOT_SAVED` |
| `DELETE /api/user/wishlist` | 200 `{ ok, items, summary, variantIds }` with an empty list; clears every row | 401, 500 |
| `POST /api/user/wishlist/[variantId]/move-to-cart` | 200 `{ ok, items, summary, variantIds }` (the row is **still saved**) | 400 `VALIDATION` / `MIN_ORDER` / `MAX_ORDER`; 404 `NOT_SAVED`; 409 `PRODUCT_UNAVAILABLE` / `OUT_OF_STOCK` |

Details:

- **Errors are `{ error, code }`** with `code` in `ALREADY_SAVED`, `NOT_SAVED`, `WISHLIST_FULL`, `VARIANT_NOT_FOUND`, `PRODUCT_UNAVAILABLE`, `OUT_OF_STOCK`, `VALIDATION`, `INTERNAL` (every 500). The client branches on `code`, never on message text.
- **POST order matters:** (1) load the variant joined to its product and require both `active`, else 404; (2) `SELECT id FROM users WHERE id = ? FOR UPDATE` - a row lock on the shopper, so two parallel taps and two parallel `COUNT(*)`s cannot both pass the checks; (3) select the existing `(user_id, variant_id)` row and answer 409 `ALREADY_SAVED`, so a duplicate never reports full; (4) `COUNT(*)` against `MAX_WISHLIST_ITEMS`, else 400 `WISHLIST_FULL`; (5) insert with `generateULID('wsh')` and `getCurrentDateTime()`, catching `ER_DUP_ENTRY` as the same 409.
- **DELETE by variant** deletes on `(user_id, variant_id)`; zero affected rows is 404 `NOT_SAVED` on purpose. `DELETE` all stays idempotent.
- **Ids query:** `SELECT variant_id FROM wishlist_items WHERE user_id = ?`. It must never create rows and never touch the catalogue query.
- **List query:** wishlist rows -> variants -> products -> categories, ordered `wi.created_at DESC, wi.id DESC`. Do **not** filter `status = 'active'`: the notice needs names for inactive products.
- **Availability is a read-time CASE:** `available` when the product and the variant are `active` and the variant is not `hide_stock` and `stock > 0`; otherwise `inactive` (product off), `unavailable` (variant off) or `out_of_stock`.
- **`optionLabel`:** one grouped query over `variant_option_values` -> `product_option_values` -> `product_options` for the page's variant ids, ordered by the option's `created_at`, joined into `Red / M`. `variantName` is `product_variants.name` when the studio set one.
- **`href`:** extract the collections route's local `productHref` (`src/app/api/public/collections/route.ts:160`) into `src/utils/Product/productHref.util.ts`, use it in both places, and append `?variant=<sku>` (URL-encoded).
- **move-to-cart:** one transaction - lock the saved row joined to its variant and product `FOR UPDATE` (404 `NOT_SAVED` if missing), require product and variant active (409 `PRODUCT_UNAVAILABLE`), require visible stock (409 `OUT_OF_STOCK`), delegate to `addVariantToCart(conn, userId, { id, min_order_qty, max_order_qty }, quantity)`, where `quantity` is the minimum order (at least 1) capped at the maximum order and `MAX_CART_QUANTITY`, so stock and min/max checks stay in one place, set `moved_to_cart_at`, commit, then reload the wishlist. The row stays saved, and the cart is refreshed by the client's `cart:updated` event instead of a piggybacked cart payload.
- **Extract the cart core first:** the add/increment half of `src/app/api/user/cart/items/route.ts` (`resolveUserCart`, the `FOR UPDATE` line read, min/max bounds, insert/update, `touchCart`) now lives in `addVariantToCart(conn, userId, variant: Pick<CartVariantRow, 'id' | 'min_order_qty' | 'max_order_qty'>, quantity)` in `src/utils/Cart/cart.util.ts`, returning `AddVariantResult`. The product lookup and stock checks stay in the route, which now calls the helper - behaviour is unchanged.
- Every response sets `Cache-Control: no-store`.

### 4.1 Studio counts (no new route)

Extend `GET /api/manager/product-studio/[id]`, which already loads every variant at line ~396 and documents its response around line 268. After the variant query:

```sql
SELECT variant_id, COUNT(*) AS wishlist_count
FROM wishlist_items
WHERE variant_id IN (?)
GROUP BY variant_id
```

Merged into the rows in JS with a default of `0`. One extra query per product open, never one per variant. `COUNT(*)` is the shopper count because `(user_id, variant_id)` is unique.

- **Product total** = `COUNT(DISTINCT wi.user_id)` across the product's variants, one scalar query. Do **not** sum the per-variant map: a shopper holding two versions would count twice, and the header would then disagree with the public number. It ships as `stats.wishlistShoppers` (the name says what is counted) and renders as a seventh stat card, `Wishlisted`.
- **Do not filter by user status.** Deactivated accounts still count, by your call. Adding `JOIN users ... status = 'active'` would quietly under-report.
- **Display-only.** Leave the future shopper list as a TODO in both the route and the chip, so the next turn finds it: `// TODO(wishlist): manager-only list of shoppers who saved this variant (needs privacy copy and its own endpoint).`

### 4.2 Public product count (not under `/api/user`)

`GET /api/public/collections/product` gains one scalar in its existing response, next to `reviews`:

```sql
SELECT COUNT(DISTINCT wi.user_id) AS wishlist_count
FROM wishlist_items wi
JOIN product_variants v ON v.id = wi.variant_id
WHERE v.product_id = ?
```

`CollectionProductDetail` (`src/types/Collection.types.ts:158-175`) gains `wishlistCount: number`. This is an aggregate, never per-user data, so the public payload stays cacheable - unlike hearts, which is exactly why they are not in here.

## 5. Types and the client store

`src/types/Wishlist.types.ts`:

```ts
export type WishlistAvailability = 'available' | 'inactive' | 'unavailable' | 'out_of_stock';

export type WishlistItemView = {
  variantId: string;
  productId: string;
  productCode: string;
  productName: string;
  productSlug: string;
  /** product_variants.name, when the studio set one. */
  variantName: string | null;
  /** 'Red / M' built server-side. */
  optionLabel: string;
  sku: string;
  imageUrl: string | null;
  price: number;
  compareAtPrice: number | null;
  stock: number;
  /** Product page with this exact version preselected. */
  href: string;
  availability: WishlistAvailability;
  /** Shopper-facing reason for the notice, null when available. */
  unavailableReason: string | null;
  addedAt: string;
};

export type WishlistSummary = { itemCount: number; availableCount: number; unavailableCount: number };

export type WishlistResponse = {
  ok: true;
  items: WishlistItemView[];
  summary: WishlistSummary;
  variantIds: string[];
};
```

`src/utils/Wishlist/wishlistLimit.util.ts`: `MAX_WISHLIST_ITEMS = 25` plus the one copy string `Your wishlist holds 25 pieces - remove one to save another`, mirroring `cartLimit.util.ts`.

`src/utils/Wishlist/wishlistStore.ts`: module state `{ status: 'unknown' | 'ready' | 'guest', variantIds: ReadonlySet<string> }` with `fetch()`, `setSaved(variantId, saved)`, `reset()` and `subscribe`. `fetch()` dedupes in flight, treats 401 as `guest`, and runs on first mount, on `wishlist:updated`, on a broadcast, and on focus when the last answer is older than 60s.

`src/app/(components)/utils/Hooks/useWishlist.ts`: `useSyncExternalStore` with a frozen empty `getServerSnapshot`, returning `{ status, variantIds, isSaved(variantId) }`. **`toggle` is not in the hook** - the product page owns its busy flag and its toasts, so it calls `addToWishlist` / `removeFromWishlist` from the store directly and applies the `code` rules in 2.2.

## 6. Wishlist page

`WishlistClient.tsx`: delete `WISHLIST_ITEMS`, the local item type, `FILTERS`, the `filter` state and `countOf` - D13 removes the chips. Keep the shell, the header and the empty state, but drop `EmptyState`'s `hasItems` / `onReset` props.

- Split `items` on `availability`. `available` renders the variant card grid; everything else renders the notice.
- Every control is locked until the first successful load.
- **Card (one per variant):** variant image (fallback to the product image), a discount pill when `compareAtPrice` is higher, `optionLabel` (or `variantName`, or the SKU) as the eyebrow, `productName`, `variantName` or `Saved 3d ago` via `formatDateTime(addedAt, { format: 'relative' })`, price with compare-at strikethrough, a filled heart that removes, and `Move to cart`. Every card in the grid is `available`, so no stock hint is needed. Two cards of the same product stay separate - key by `variantId`, never `productId`.
- **Notice:** `Some saved pieces are no longer available`, collapsible, hidden when empty. **No number**: this page shows no totals at all (D14). One row per variant: `Crochet Tote · Red / M — Out of stock`, with an X (`aria-label` `Remove <name> from your wishlist`). The X goes through the store's `removeFromWishlist`, so every heart in the tab clears too.
- **Empty states:** no rows at all -> the empty CTA. Rows exist but none is available -> a `Nothing available right now` state under the notice, still with the browse link.
- `removeItem` is optimistic and rolls back on anything except `404 NOT_SAVED`; `moveToCart` keeps the row, toasts, and dispatches `cart:updated` so the navbar badge refreshes.
- Failure -> `ErrorState` with retry; loading -> `CustomLoader`.

## 7. Studio variant hearts

- `ProductVariantSummary` (`src/utils/zod/product/manager.productDetail.zod.ts:346`) gains `wishlistCount: number`. Update the route's response comment at `[id]/route.ts:~268` too.
- `VariantRow` (`ProductDetailClient.tsx:742`) gets one chip in the existing badge row after the `hideStock` badge: a filled `<Heart>` plus the count in `tabular-nums`. **Active rows use rose** (`border-rose-200/70 bg-rose-50 text-rose-600`, filled heart) because the saves are live interest; **disabled rows are monochrome** (`border-stone-200/70 bg-stone-50 text-stone-500`, outline heart), so a retired version shows the interest it earned without competing with a live one.
- **It must be a `<span>`, not a button**: the whole row is a `Link`, and a nested interactive element is invalid HTML and steals the row's tap target.
- Show `0` as well as positive counts, so the absence of saves is legible. `title` and `aria-label`: `Saved by 3 shoppers` (singular-aware). The `Heart` icon is `aria-hidden`.
- Both groups pick it up for free because `VariantGroup` renders `VariantRow` for active and disabled alike; verify the disabled tone still looks right (the group's dot is already `bg-stone-400`).
- Counts include saved rows for disabled variants and inactive products, which is the point: a manager should see demand for something switched off.
- **Header total:** the product payload gains `stats.wishlistShoppers` (type `ProductDetailStats`) and `StatsStrip` (`ProductDetailClient.tsx:212`, rendered at line 169) shows a seventh card, `Wishlisted` / `Shoppers who saved it`, whose value is the same rose-accented card style as the rest of the strip (the monochrome rule is about the per-variant chip, not the header). The grid becomes `grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-7` so seven cards stay readable.
- The chip and the total are read-only. No link, no click handler - just the TODO above.

## 8. Work order

| Phase | Deliverable | Files |
|---|---|---|
| 1 | Table, mirrored schema, applied migration | migration file, `LATEST_SCHEMA.sql` |
| 2 | Shared pieces | `types/Wishlist.types.ts`, `utils/Wishlist/{wishlist,wishlistLimit}.util.ts`, `utils/zod/wishlist/wishlist.zod.ts`, extracted `utils/Product/productHref.util.ts`, `addVariantToCart` in cart util, `utils/Formator/formatCompactCount.util.ts`. **No `variantLabel.util.ts`**: the `Red / M` label is built inside `wishlist.util.ts`, where it is the only consumer |
| 3 | User API | the six routes, `no-store`, code-based errors |
| 4 | Product page (heart + count) | `utils/Wishlist/wishlistStore.ts`, hook, `CollectionProduct.tsx`, the count in `/api/public/collections/product`, `Collection.types.ts`; delete the card stub in `CollectionCard.tsx` |
| 5 | Wishlist page | `WishlistClient.tsx` |
| 6 | Studio hearts | `[id]/route.ts` merge, `ProductVariantSummary`, `VariantRow` chip |
| 7 | Manager trend | extracted bucket helper `utils/AdminRange/adminTrend.util.ts` (the dashboard route now imports it), `api/manager/wishlist-trend`, `manager/wishlist-trend` page |
| 8 | Docs | `README_WISHLIST_WORKING.md` (as-built), this plan reconciled, `PROJECT_STRUCTURE.md`, the cart README note |

## 9. Copy-paste prompt

```
--- BEGIN PROMPT ---
Read `src/assets/docs/Project_Based/README_WISHLIST_PLAN.md` end to end, then implement it in the eight phases listed in section 8. Do not skip phase 2: the href, variant-label and cart-core extractions are what keep phases 3-7 from duplicating logic.

Non-negotiable invariants:
1. A wishlist row is a VARIANT. Two variants of one product are two rows and two separate cards. Never dedupe by product id.
2. Hearts exist ONLY on the product page. Do not add one to collection cards, and do not change `/api/public/collections`.
3. Cap is 25 rows. Check the duplicate before the cap; a re-save answers 409, never 'full'.
4. POST answers 409 ALREADY_SAVED, DELETE answers 404 NOT_SAVED, and the client corrects its optimistic state from the code instead of rolling back.
5. The heart follows the selected variant and is locked until the ids answer lands; 401 means guest, not an error.
6. Guests go to /login?callbackUrl=<current path + query> and tap again after login. No auto-save, no addWish param.
7. The wishlist page renders available variants as cards and unavailable ones as a notice row with a name and an X. Availability is computed on read, never stored.
8. No filter chips and no sort control on the wishlist page.
9. The studio shows a monochrome heart + count on every variant row, active and disabled, plus the product total in the header, both from ONE grouped query. The chip is a span, because the row is a link, and both stay display-only.
10. The public product page shows a product-level distinct-shopper count, compact (`9,949` -> `9.95K`, `9,995` -> `10K`, `10,000` -> `10K`), hidden at 0, and it arrives with the product payload - no extra request.
11. Every response is no-store, and every error body is `{ error, code }`.

Before writing each helper, grep for an existing one (`generateULID`, `getCurrentDateTime`, `formatCurrency`, `toNumber`, `getApiErrorMessage`, `invalidInput`, `isDuplicateEntry`, `formatDateTime`, `requireAuth`, `requireManager`, `parseRange`). Two copies of a helper is a defect. Re-read the extracted cart core against the original before deleting it.

Verify with `npx tsc --noEmit`, `npx eslint <changed files>` and `npx next typegen`. Do not run the dev server. Report runtime behaviour as manually untested.
--- END PROMPT ---
```

## 10. Traps

- Do not put a heart back on the cards. The card cannot represent a version choice, and the catalogue payload must stay untouched.
- `ER_DUP_ENTRY` is a 409, not a 500 and not a silent 200.
- Check duplicate before cap, or a re-save on a full list reports the wrong error.
- The list query must not filter `status = 'active'`; the notice needs names for disabled pieces.
- Availability is read-time, or reactivation needs a backfill.
- Two rows of one product are correct; keying cards by `productId` would silently merge them.
- `href` uses the SKU (`?variant=<sku>`), not the variant id.
- `useSyncExternalStore` needs a stable `getServerSnapshot` or hydration mismatches.
- Module store state outlives client navigation: reset it on sign-out.
- `/api/user` is rate-limited in `src/proxy.ts`; a heart storm returns 429 and the client must surface that message.
- A guest tap must never write, and the ids GET must never insert.
- The studio chip must not be a button inside the row's `Link`, and its count must come from one grouped query, not one query per variant.
- Disabled variants still count: filtering the count query by status would hide exactly the demand a manager is looking for.
- The public count is **distinct shoppers**, the studio per-variant count is rows. They can differ for a multi-version shopper; that is correct, do not 'fix' it by summing.
- Choose the compact tier with integer thresholds. `9_995 / 1000 < 9.995` is float-dependent and prints `9.99K` when it should print `10K`.
- Do not use the compact formatter in the studio, on the wishlist page, or in the trend report. Managers want `4,532`, not `4.5K`; the wishlist page shows no count at all.
- Move to cart **keeps** the row (`moved_to_cart_at`). Deleting it there would destroy the signal and surprise the shopper who wanted it in both places.
- The wishlist page's remove must go through the store (`removeFromWishlist`), not a bare `axios.delete`, or the other tabs' hearts and the shared id set go stale until the next focus.
- `/manager/wishlist-trend` is a **manager** surface: the page sits under `/manager` (the nav link in `MANAGER_LINKS`) and so does its API, `/api/manager/wishlist-trend`, guarded by `requireManager()`. Admins and super admins reach both through the rank check - do not add an `/admin` page or route for it.
- For any new endpoint, pick the guard from the nav list that owns the page (`README_API_STRUCTURE.md` has the table). Do not add a second admin-only route for a manager page - `requireManager()` already admits admins and super admins.
- `/manager/wishlist-trend` carries no per-shopper data. Do not add a `userId` column there without an explicit privacy decision.

## 11. Manual test script

1. Collection cards have no heart anywhere; open a product and confirm the heart is there.
2. Signed out, tap the product heart; `/login` opens and returns to the same product and version. The heart is still an outline; tap again to save.
3. Save Red, switch to Blue, save Blue; the wishlist page shows two separate cards for the same product.
4. Switch back to Red; its heart is filled. Switch to an unsaved version; outline.
5. Save an out-of-stock version; it works. It is **not** a card - it lands in the notice as `Out of stock` until stock returns.
6. Tap twice quickly; one row in MySQL, no duplicate, no 500.
7. Two tabs, same unsaved version: save in A, tap in B; B toasts 'already' and fills.
8. Two tabs, same saved version: remove in A, tap in B; B toasts 'not in' and empties.
9. Save 25 rows, try a 26th; the cap message appears. Remove one and save again.
10. Log out; hearts empty immediately. Sign in as another shopper; a different list.
11. Disable the saved version in the studio; the wishlist card leaves the grid and appears in the notice as `Product - Version`. Click the X; the row goes.
12. Re-enable it; it is a card again after reload. Disable the whole product instead; the same thing happens.
13. Move an available card to cart; the cart line is that exact version, the navbar badge refreshes, and **the wishlist row stays** (moving is not giving up).
14. Open the product in the studio: active and disabled rows both show a monochrome heart + count; the number matches `SELECT COUNT(*) FROM wishlist_items WHERE variant_id = ?`.
15. The header stat strip's `Wishlisted` card shows distinct shoppers for the product - equal to the public count, **not** the sum of the variant chips. Neither the chip nor the card is clickable.
16. The product page shows the count chip only after the first save, and its number equals `SELECT COUNT(DISTINCT user_id) FROM wishlist_items wi JOIN product_variants v ON v.id = wi.variant_id WHERE v.product_id = ?`. Switch version: it does not change.
17. `formatCompactCount` matches the table in 2.4 for 10, 999, 1_000, 4_500, 9_949, 9_995, 10_000 and 999_500.
18. `/manager/wishlist-trend` as manager, all four ranges; as customer, redirected.

## 12. Acceptance criteria

1. A row is one variant; two variants of a product produce two rows and two cards.
2. No collection card renders a heart, and `/api/public/collections` is byte-identical to today.
3. The product-page heart toggles the selected variant, is locked until the ids answer, and never flashes empty. One ids call per product page.
4. First tap POSTs, second DELETEs; a stale tab's POST gets 409 and its DELETE gets 404, and both self-correct with a toast.
5. The 26th row answers 400 `WISHLIST_FULL`; re-saving an existing variant answers 409.
6. Logout clears the client store; the next shopper sees their own list only.
7. Guests return to the same product and version after login and save nothing until they tap again.
8. The wishlist page shows available variants as cards with image, product name, version label, price, relative date, remove and move-to-cart.
9. Unavailable variants appear only in the notice, named, with a working X; the chips are gone.
10. Disabling and re-enabling a variant or product moves the card out of and back into the grid with no extra code. Deleting a variant removes its saved rows only after the manager confirms the impact; a blocked delete leaves them untouched.
11. Move to cart adds that exact variant, respects stock and order limits, stamps `moved_to_cart_at` and keeps the row - all in one transaction.
12. The studio shows a heart + exact count on every variant row in both groups (rose when active, monochrome when disabled), and the header shows the product's distinct shoppers - one grouped query plus one scalar, display-only, matching `wishlist_items`.
13. `/manager/wishlist-trend` renders trend, totals and top products for all four ranges.
14. The public product page shows the compact distinct-shopper count, hidden at 0, from the product payload with no extra request, formatted exactly as the 2.4 table says (`9,949` -> `9.95K`, `9,995` -> `10K`).
15. `tsc`, `eslint` and `next typegen` are clean, and `README_WISHLIST_WORKING.md` exists.

## 13. What shipped, and where it differs from the plan

The eight phases are in the tree. Nothing was executed against a database: every
statement about runtime behaviour below is a reading of the code, verified by
`npx tsc --noEmit` (0 errors), `npx eslint` on all 31 touched files (0 problems) and
`npx next typegen`.

| Planned | Built | Why |
|---|---|---|
| `utils/Product/variantLabel.util.ts` | not created | The only caller is `wishlist.util.ts`, which builds `Red / M` from the option query it already runs. A one-call-site helper would be indirection, not reuse. |
| `stats.wishlistSaves` | `stats.wishlistShoppers` | The value is `COUNT(DISTINCT user_id)`, and the name now says so. The per-variant chip is `wishlistCount` (rows, i.e. shoppers per version). |
| `addVariantToCart(conn, userId, variantId, qty)` | `addVariantToCart(conn, userId, variant, qty)` | The caller has just read `min_order_qty` / `max_order_qty` under `FOR UPDATE`; passing the row avoids a second lookup and a second place to read the bounds. |
| `move-to-cart` returns `{ ..., cart }` | returns the wishlist payload only | The cart badge already refetches on the `cart:updated` event, and the row is not removed - the page needs the wishlist, not a cart copy. |
| `POST` returns `{ ..., added: true }`, `DELETE` `{ ..., removed: true }` | plain `WishlistResponse` | One response type everywhere; the HTTP status already says whether the write happened. |
| `OUT_OF_STOCK` as 400 | 409 | It is a state conflict (the saved piece is no longer buyable), exactly like `PRODUCT_UNAVAILABLE` next to it. Both are 409 and the client branches on `code`. |
| `/api/admin/wishlist-trend` + `/admin/wishlist-trend` page | `api/manager/wishlist-trend/route.ts` + `manager/wishlist-trend/page.tsx` only | The feature is a manager surface end to end. `requireManager()` is rank-based (manager 1, admin 2, super admin 3), so admins and super admins open the same page and the same handler; `/api/admin/*` would gate the managers the nav link exists for. A second copy - page or route - only duplicates wiring and can drift, so neither exists. |
| trend helpers kept inside `api/admin/dashboard/route.ts` | extracted to `utils/AdminRange/adminTrend.util.ts` | The dashboard route and the new report must agree on buckets, labels and zero-filling. The route now imports `fetchTrend` and `rangeWindow`; its behaviour is unchanged. |
| studio chip monochrome in both groups | rose when active, monochrome when disabled | Your call: a live version's interest should read as interest, a retired one as metadata. |
| studio header total as a KPI in the existing strip | a seventh `Wishlisted` card | Same component, same block, no new surface; the grid gains `xl:grid-cols-7`. |
| wishlist notice "with a count" | notice with no number | D14 - the page shows no totals. The wording (`Some saved pieces are no longer available`) carries the meaning without a figure. |
| `useWishlist` returns `toggle` | returns `{ status, variantIds, isSaved }` | The product page owns its busy flag, its toasts and its login redirect, so the toggle lives there and the store stays a store. |

Deliberately **not** built, each with a `// TODO(wishlist)` in the tree where it belongs: a manager-facing list of the shoppers behind a count (needs its own endpoint and privacy copy), a `moved_to_cart_at` report (the trend endpoint is save-volume only), and any price-drop or restock notification.

A later Product Studio change added hard delete for products and variants (see `README_PRODUCT_STUDIO.md`). It does not change the wishlist contract: an in-progress order blocks the delete, finished orders keep their line snapshots, and the delete path removes the saved rows only after the manager confirms the impact. The FK cascade remains the backstop, not the primary path.

Files added or changed:

| Area | Files |
|---|---|
| Data | `Migrations/20261129094512000_wishlist_items.sql`, `Dump/LATEST_SCHEMA.sql` |
| Shared | `types/Wishlist.types.ts`, `types/Collection.types.ts`, `utils/Wishlist/{wishlist,wishlistLimit}.util.ts`, `utils/Wishlist/wishlistStore.ts`, `utils/Product/productHref.util.ts`, `utils/Formator/formatCompactCount.util.ts`, `utils/zod/wishlist/wishlist.zod.ts`, `utils/Api/apiResponse.util.ts`, `utils/Cart/cart.util.ts`, `utils/AdminRange/adminTrend.util.ts` |
| User API | `api/user/wishlist/route.ts`, `.../ids/route.ts`, `.../[variantId]/route.ts`, `.../[variantId]/move-to-cart/route.ts`, `api/user/cart/items/route.ts` |
| Public API | `api/public/collections/route.ts`, `api/public/collections/product/route.ts` |
| Staff API | `api/manager/product-studio/[id]/route.ts`, `api/admin/dashboard/route.ts`, `api/manager/wishlist-trend/route.ts` |
| UI | `Pages/CollectionProduct.tsx`, `Pages/CollectionCard.tsx`, `Pages/Dashboard/WishlistClient.tsx`, `Pages/Manager/ProductDetailClient.tsx`, `Pages/Admin/WishlistTrendClient.tsx`, `Navbar/NavbarClient.tsx`, `utils/Hooks/useWishlist.ts`, `dashboard/wishlist/page.tsx`, `manager/wishlist-trend/page.tsx` |


