# Wishlist — design decisions

`README_WISHLIST_WORKING.md` walks through what the wishlist does, request by
request. This file records **why** it is shaped this way, so a change that looks
harmless is not made in ignorance of the reason behind the current shape.

Two invariants frame everything below:

- Hearts live on the **product page only**. Collection cards carry no heart, so the
  catalogue payload stays free of per-user data.
- A saved row is one **variant**, never one product.

## 1. Decisions

| # | Decision | Why |
|---|---|---|
| D1 | **Variant-level rows.** One row per `(user_id, variant_id)`; two versions of one product are two rows and two cards. | The variant is what has a price, a photo and stock. |
| D2 | No `wishlists` parent table. | Rows have no lifecycle, so a parent adds a join and a resolve-or-create race for nothing. |
| D3 | Hard delete. A stale tab gets **409 `ALREADY_SAVED`** on `POST` and **404 `NOT_SAVED`** on `DELETE`, each carrying a `code`. | Two tabs can disagree; the code is how the stale one learns the truth without a message-text guess. |
| D4 | Guests are sent to `/login?callbackUrl=<path + query>` and tap again after signing in. Nothing is written on their behalf and no auto-save exists. | The server never guesses whose wishlist a guest tap belongs to, and no component has to strip a parameter afterwards. |
| D5 | List and mutation responses are `{ ok, items, summary, variantIds }` with `Cache-Control: no-store` (move-to-cart adds `alreadyInCart` when nothing was added); the ids call returns only `{ ok, variantIds }`. | The page never needs a second fetch, and the heart gets the id list for free. |
| D6 | **No heart on collection cards.** The only heart is on the product page, where a variant is selected. The page fetches `GET /api/user/wishlist/ids` once. | A card shows one version, so a card heart silently picks a variant for the shopper. Without it, `/api/public/collections` needs no change and the busiest page makes zero wishlist requests. |
| D7 | Move to cart is one server transaction that uses the **saved variant** and reuses the cart's add core (`addVariantToCart`). | The variant choice is already made, so there is no guessing and no two-call rollback. |
| D8 | An unavailable saved variant is **not** a card. It moves into a notice naming `Product - Version` with an X to remove it; availability is computed on every read. | Re-enabling the variant or product brings the card back with no backfill and no extra code. |
| D9 | The studio shows a heart + exact count on every variant row — rose on active rows, monochrome on disabled rows — plus a product-level total in the header stat strip, both read from `wishlist_items`. Display-only. | A manager sees which versions shoppers are holding, next to the versions themselves. Counts include deactivated accounts: a save is a save. |
| D10 | `wishlist_items.moved_to_cart_at` is the conversion signal, plus a manager trend endpoint and page. | Conversion reporting without an events table. The column means **last moved**, so shopping the same piece twice keeps both dates honest. |
| D11 | Out of scope: multiple named lists, sharing, price-drop emails, guest lists, notes, notifications. | Each one needs its own privacy decision and surface; none is implied by "save this version". |
| D12 | Cap is **25 saved variants** per shopper, with the duplicate check first. | Bounds the ids payload, the notice and the page. Checking duplicates first means a re-save never reports "full". |
| D13 | No filter chips and no sort control on the wishlist page, and no totals on it either. | Out-of-stock pieces are not cards any more, so chips would filter nothing; staff surfaces carry the numbers. |
| D14 | The public product page shows a compact heart chip (`435`, `1.0K`, `4.5K`, `9.95K`, `10K`), product-level distinct shoppers, hidden at 0. The studio and `/manager/wishlist-trend` show full numbers, never `K`. | Social proof where the shopper decides, exact figures where staff act. |

## 2. Why the heart sits on the product page

Opening the product is where the version choice lives: the page tracks the
selected variant in the URL path and rewrites it on selection (dropping any `?variant=`). A card
has no such choice, so any heart there would have to guess — and a guessed variant is
a wrong row in the database.

Two consequences follow:

- Discovery is one step longer: the shopper opens a piece to save it, or uses the
  nav link.
- `CollectionCard.tsx` renders no save control, and the catalogue payload carries no
  wishlist field.

### 2.1 How the product-page heart knows

1. On mount, `useWishlist()` calls `GET /api/user/wishlist/ids` → `{ ok, variantIds }`.
   One request per product page, deduped, at most 25 ids.
2. A 401 is cached as `guest` with an empty set — no `/api/auth/profile` probe and no
   console noise.
3. The heart renders in the detail header, or in the buy row in place of the quantity
   stepper when the piece is sold out (never both), so state lives in one module store
   read through `useSyncExternalStore`; switching variant re-renders it instantly.
4. Three states: `unknown` → `ready` | `guest`. The button is **locked** (a `disabled`
   button, dimmed with `cursor-wait` and `opacity-40`) while `unknown`, while a toggle
   is in flight, and while the product itself is resolving, so a saved heart never
   flashes empty and no tap can race the fetch. A stable `getServerSnapshot` is
   mandatory or hydration mismatches.
5. An out-of-stock active variant can be saved — that is the point of a wishlist.
   Inactive variants are not selectable on the product page; the API also rejects one
   with `PRODUCT_UNAVAILABLE` if posted directly.
6. The toggle verb follows this tab's state: unsaved → `POST`, saved → `DELETE`. The
   server breaks the tie: `409 ALREADY_SAVED` keeps the heart filled and `404
   NOT_SAVED` keeps it empty, both **without a toast** — the optimistic state was
   already right. Every other failure rolls the set back. The store then broadcasts
   `wishlist:changed`, so other tabs refetch instead of trusting a payload.
7. `BroadcastChannel('wishlist')` plus a focus refetch (older than 60s) keep the stale
   window small; they are best effort, the server's answer is the authority.
8. Both sign-out buttons in `NavbarClient.tsx` dispatch `wishlist:reset` before
   `signOut({ callbackUrl: '/' })`, because module state survives client navigation.
9. Rejected alternatives: a per-card GET (the cards have no hearts, so it is moot),
   `saved` inside `/api/public/collections` or the public product payload (turns a
   cacheable response into per-user data and risks cross-shopper leaks), and
   localStorage or a cookie of ids (stale, and a cookie is untrusted server-side).

### 2.2 Login round-trip

`router.push('/login?callbackUrl=' + encodeURIComponent(pathname + search))`, so the
shopper returns to the same product **and the same version**. The document reloads,
the store fetches with the new cookie, and they tap the heart again.

### 2.3 Public wishlist count

The product page shows social proof under the rating: a heart chip with the compact
count, placed right after `ReviewStars`.

- The number arrives with the product payload (`CollectionProductDetail.wishlistCount`),
  so there is no extra request and no late flash.
- **Product-level, not per variant.** The count must not jump when the shopper switches
  version.
- **Distinct shoppers:** `COUNT(DISTINCT wi.user_id)` joined through every variant of
  the product. Someone holding two versions counts once. Inactive variants still
  contribute — the saves are real, and a public number should not drop when a manager
  disables a version.
- **Hidden entirely at `0`.** No `0 saved` negative social proof and no empty chip.
- The compact number is visible; the exact one sits in `title` and `aria-label`
  (`4,532 people saved this`). The heart icon is `aria-hidden`.
- **Scope of the compact format:** this page only. The wishlist page shows no count at
  all, and the studio and `/manager/wishlist-trend` show full numbers (`4,532`).

The formatter is `src/utils/Formator/formatCompactCount.util.ts`, next to
`formatCurrency.util.ts` and `formatDateTime.util.ts`.

| Input | Output | Rule |
|---|---|---|
| 10 / 100 / 435 | `10` / `100` / `435` | below 1,000, exact |
| 1,000 | `1.0K` | 1K–9.99K: up to two decimals, trailing zeros trimmed, at least one decimal kept |
| 4,500 | `4.5K` | same rule |
| 9,949 | `9.95K` | same rule |
| 9,995 | `10K` | rounds to 10, so it rolls into the integer tier |
| 10,000 / 12,345 | `10K` / `12K` | 10K–999.4K: rounded integer |
| 999,500 | `1.0M` | rolls over instead of printing `1000K` |
| 4,532,000 | `4.53M` | M follows the same shape as K |
| 10,000,000 | `10M` | 10M and above: rounded integer |

Implementation notes:

- Choose the tier with integer comparisons (`n < 9_995`, `n < 999_500`,
  `n < 9_995_000`), never `k < 9.995`. Float noise flips the rollover and prints
  `9.99K` for 9,995.
- Trim helper: `value.toFixed(2)`, strip trailing zeros, then append `.0` if no decimal
  point survived. `1.00` → `1.0`, `4.50` → `4.5`, `4.53` → `4.53`.
- In the M branch clamp the value up when it rounds below 1M, so 999,500 prints `1.0M`
  rather than `0.99M`.
- Clamp `NaN` and negatives to `0`.

## 3. Data model

The table is `wishlist_items` (`20261129094512000_wishlist_items.sql`, mirrored in
`LATEST_SCHEMA.sql`).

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

- **No `product_id` column.** It is derived from the variant, so it cannot drift.
- **`UNIQUE (user_id, variant_id)` is the race guard**, not a nicety: `ER_DUP_ENTRY`
  becomes 409, never a 500.
- `idx_wishlist_variant` serves the studio's grouped count and the trend report;
  `idx_wishlist_user_created` serves the list and the ids call.
- New table, so the FKs go inline in `CREATE TABLE`; TiDB still forbids FKs in `ALTER`.

## 4. Concurrency and integrity

- `POST` locks the shopper's `users` row (`SELECT … FOR UPDATE`) before counting and
  inserting, so two parallel taps cannot both see 24 rows and end at 26. The existing-row
  check runs **before** the cap, so a re-save on a full list answers `409 ALREADY_SAVED`,
  never "full".
- `DELETE` by variant affects zero rows → `404 NOT_SAVED` on purpose; `DELETE` all stays
  idempotent.
- Availability is computed on read (`available` / `unavailable` / `inactive` /
  `out_of_stock`), never stored.
- The list query never filters `status = 'active'`: the notice needs the names of
  disabled pieces.
- A deleted variant takes its saved rows with it; the delete path removes them
  explicitly and the FK cascade is the backstop. A vanished variant is never turned
  into an `unavailable` row — there is nothing left to restore.

## 5. Where the feature is guarded

- `/api/user/**` is gated by `src/proxy.ts` (401 JSON for guests) and rate-limited;
  every handler also calls `requireAuth()` for a trusted `session.user.id`.
- `/manager/wishlist-trend` is a **manager** surface end to end: page under `/manager`
  (nav link in `MANAGER_LINKS`), API at `/api/manager/wishlist-trend` with
  `requireManager()`. That guard is rank-based, so admins and super admins reach the
  same page and handler — there is no admin-only copy, and none is needed.
- The trend report carries no per-shopper data.

## 6. Manual test script

1. Open a product: the heart is there. Collection cards have no heart anywhere.
2. Signed out, tap the heart; `/login` opens and returns to the same product and
   version. The heart is still an outline; tap again to save.
3. Save Red, switch to Blue, save Blue; the wishlist page shows two separate cards for
   the same product.
4. Switch back to Red: its heart is filled. Switch to an unsaved version: outline.
5. Save an out-of-stock version; it is saved and lands in the notice as `Out of stock`
   until stock returns.
6. Tap twice quickly: one row in MySQL, no duplicate, no 500.
7. Two tabs, same unsaved version: save in A, tap in B — B fills with no error toast.
8. Two tabs, same saved version: remove in A, tap in B — B empties with no error toast.
9. Save 25 rows, try a 26th: the cap message appears. Remove one and save again.
10. Log out: hearts empty immediately. Sign in as another shopper: a different list.
11. Disable the saved version in the studio: the card leaves the grid and appears in the
    notice as `Product - Version`. Click the X: the row goes.
12. Re-enable it: it is a card again after reload. Disable the whole product instead:
    the same thing happens.
13. Move an available card to cart: the cart line is that exact version, the navbar
    badge refreshes, and the wishlist row stays.
14. Open the product in the studio: active and disabled rows both show a heart + count;
    the number matches `SELECT COUNT(*) FROM wishlist_items WHERE variant_id = ?`.
15. The header stat strip's `Wishlisted` card equals the public count, not the sum of
    the variant chips. Neither the chip nor the card is clickable.
16. The product page's count chip appears only after the first save and does not change
    when the version changes.
17. `formatCompactCount` matches the §2.3 table for 10, 999, 1_000, 4_500, 9_949,
    9_995, 10_000 and 999_500.
18. `/manager/wishlist-trend` as manager, all four ranges; as customer, redirected.

## 7. Traps

- Do not put a heart back on the cards. A card cannot represent a version choice, and
  the catalogue payload must stay untouched.
- `ER_DUP_ENTRY` is a 409, not a 500 and not a silent 200.
- Check the duplicate before the cap, or a re-save on a full list reports the wrong error.
- The list query must not filter `status = 'active'`; the notice needs those names.
- Availability is read-time, or reactivation needs a backfill.
- Two rows of one product are correct; keying cards by `productId` merges them silently.
- `href` is the canonical variant URL (`/collections/{category}/{subcategory}/{productSlug}/{variantSku}`), built with `buildProductHref()`. No `?variant=` is added.
- `useSyncExternalStore` needs a stable `getServerSnapshot` or hydration mismatches.
- Module store state outlives client navigation: reset it on sign-out.
- `/api/user` is rate-limited in `src/proxy.ts`; a heart storm returns 429 and the client
  must surface that message.
- A guest tap must never write, and the ids GET must never insert.
- The studio chip is a `<span>`, not a button: the row is a `Link`, and a nested
  interactive element is invalid HTML that steals the tap target.
- Disabled variants still count: filtering the count query by status hides exactly the
  demand a manager is looking for.
- The public count is **distinct shoppers**, the per-variant count is rows. They differ
  for a multi-version shopper; that is correct, do not "fix" it by summing.
- Choose the compact tier with integer thresholds, or 9,995 prints `9.99K`.
- Do not use the compact formatter in the studio, on the wishlist page or in the trend
  report.
- Move to cart **keeps** the row (`moved_to_cart_at` records it).
- The wishlist page's remove goes through the store (`removeFromWishlist`), not a bare
  `axios.delete`, or the other tabs' hearts go stale until the next focus.
