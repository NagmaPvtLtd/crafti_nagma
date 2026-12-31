# Cart — login-first, no guest carts

The cart belongs to a **signed-in user**. There is no guest cookie, no
`session_id` cart, and nothing is stored locally in the browser. Everything a
shopper puts in a cart is written to MySQL under their `users.id`, so it follows
them across devices.

Scope here: the cart only. Orders and payments live in `README_PAYMENTS.md`;
variant personalization is stored on cart lines (see below), and wishlist sync
lives outside this document.

## Cart summary and Razorpay fee

The cart totals are computed on the server and returned as `pricing` in paise:
Items subtotal, Delivery fee, any applied coupon discount row, Razorpay fee (net)
and Grand Total. `CartClient` renders `pricing` with `formatPaise()` and no longer
computes delivery or calls `POST /api/user/checkout/razorpay-fee` (the endpoint
stays for compatibility). The fee is 2% of the **pre-fee total** (items plus
delivery, after items/delivery discounts, plus extra charges when present) plus
18% GST on that fee; a fee coupon reduces the fee itself. Grand Total is
`grandTotalPaise`. `POST /api/user/orders` stores the same breakdown. See
`README_PAYMENTS.md` and `README_DISCOUNTS.md` for the full money model.

## Coupons on the cart

- A cart holds at most one coupon in `carts.discount_id`.
- `POST /api/user/cart/discount` with `{ code }` applies or replaces it;
  `DELETE /api/user/cart/discount` removes it (idempotent, allowed even when the
  feature toggle is OFF).
- `GET /api/user/cart`, every cart mutation and `DELETE /api/user/cart`
  revalidate the stored coupon. A coupon that is invalid, no longer qualifies,
  was deactivated or expired, or arrived while `backend:discount` is OFF is
  cleared and the response carries `discountRemoved: { reason, code, message,
  discountCode }`. `CartClient` shows that message as an error toast.
- Every cart response now carries `pricing` (paise breakdown), `discount` (code,
  component, value and `discountAmountPaise`, or `null`) and `discountRemoved`
  (notice or `null`). Client-side totals use `pricing`; item and summary rupee
  fields stay for older consumers.
- `CartClient` shows the coupon box (apply/replace), an applied-coupon row with
  the code, component label, discount amount and a remove button. Busy states
  and server error messages come from the API.
- Usage limits are not checked on the cart: they are checked when the shopper
  clicks Pay Now. See `README_DISCOUNTS.md` for the full coupon rules.

## Tables (no migration of their own)

```sql
carts      (id, user_id, session_id, status, discount_id, created_at, updated_at)
cart_items (id, cart_id, variant_id, quantity, personalization_data, …)
```

- `carts.discount_id` holds the cart's single coupon (`discounts.id`) or `NULL`.
  It is cleared on empty, on order placement and whenever revalidation fails.
- `carts.user_id` is the only owner column used.
- `carts.status = 'active'` is the user's live cart. `uq_carts_user_active
(user_id, status)` makes it one-per-user, which is what
  `resolveUserCart()` relies on for its duplicate-key race handling.
- **`carts.session_id` is reserved and unused.** It exists for a possible guest
  cart before login, which this feature deliberately does not build. Do not read
  or write it from cart code.
- `cart_items.personalization_data` stores the shopper's validated personalization
  for that line as JSON `{ "text": string | null, "date": string | null }`
  (`date` is ISO UTC), or `NULL` when none. `POST /api/user/cart/items` validates
  it against the variant's current personalization settings before writing.
- `uq_cart_variant (cart_id, variant_id)` means one line per variant; adding the
  same variant again increments the line's `quantity` **and replaces the line's
  `personalization_data` with the newly submitted value**. Different variants of
  the same base product are independent lines, so one product page can fill
  several lines (e.g. Red / M and Red / L) and each keeps its own quantity.

## The login-first rule

| Where                       | Guest                              | Signed in              |
| --------------------------- | ---------------------------------- | ---------------------- |
| `POST /api/user/cart/items` | 401 from `src/proxy.ts`            | Adds / increments      |
| `GET /api/user/cart`        | 200, empty cart                    | Cart + items + summary |
| `/cart` page                | 307 → `/login?callbackUrl=%2Fcart` | Renders the cart       |

`CollectionProduct.tsx` reacts to the 401 by navigating to

```
/login?callbackUrl=<product path>%3Fvariant%3D<sku>%26addCart%3D<variantId>%26qty%3D<n>
```

The Google button in `LoginClient` already honours `callbackUrl`, so after the
round-trip the shopper lands back on the same product with the item still queued.

### `addCart` / `qty` contract

The product page reads two query params on mount:

| Param     | Value                    | Meaning                              |
| --------- | ------------------------ | ------------------------------------ |
| `addCart` | `product_variants.id`    | Add this variant once the page opens |
| `qty`     | integer 1–100 (optional) | How many; defaults to 1              |

- A ref guard (`autoAddRef`) makes the add happen **exactly once** per mount, so
  React strict-mode double effects and re-renders cannot add twice.
- The POST runs, then `router.replace()` rewrites the URL **without** `addCart`
  and `qty`, keeping any `variant` param the page added. Refreshing or sharing
  the resulting URL never re-adds.
- The same params work for a manual Google sign-in round-trip: they are part of
  the URL, not client state.
- If the auto-add fails (e.g. stock ran out while they were signing in), the
  server's message is toasted, the params are still cleaned up, and the shopper
  is left on the clean product page.

## Endpoints

All live under `/api/user/cart` — already guarded by `src/proxy.ts` (401 JSON for
guests), and each handler calls `requireAuth()` so it has a trusted
`session.user.id`. The one exception is `GET /api/user/cart`: `src/proxy.ts` lets
a guest `GET` through and the handler answers 200 with the empty payload
(`emptyCartPayload()`: `{ ok: true, items: [], summary: { itemCount: 0, quantity:
0, subtotal: 0 }, pricing: EMPTY_PRICING_BREAKDOWN, discount: null,
discountRemoved: null }`) instead of a 401, so storefront widgets that poll the
cart never hit a bad request. Mutations (`POST` / `PATCH` / `DELETE`) stay 401 for
guests. Responses are `Cache-Control: no-store`. `POST` and `DELETE` on
`/api/user/cart/discount` share the cart response shape; the proxy rate-limits
that pair at 30 requests per 60 seconds (5-minute block on excess).

| Endpoint                                  | Behaviour                                                                                                                                                        | Errors                                                                                                                                |
| ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/user/cart`                      | Creates the active cart lazily; returns items + summary. A brand-new user gets an empty cart, never a 404. A guest gets the same empty cart with 200, not a 401. | 403, 500 (guest: none — 200 empty)                                                                                                    |
| `POST /api/user/cart/items`               | Body `{ variantId, quantity? }`. Adds a new line or increments the existing one.                                                                                 | 400 validation, 400 `"Out of stock"`, 400 min/max order messages, 409 missing/inactive/hidden variant, 401, 500                       |
| `PATCH /api/user/cart/items/[variantId]`  | Body `{ quantity }` 0–100. `0` deletes the line. Setting 1–100 is **not** stock-capped, but must respect the variant's min/max order.                            | 400 validation, 404 line not in cart, 409 missing/inactive/hidden variant, 400 `"Out of stock"`, 400 min/max order messages, 401, 500 |
| `DELETE /api/user/cart/items/[variantId]` | Removes one line. Idempotent.                                                                                                                                    | 400 bad id, 401, 500                                                                                                                  |
| `DELETE /api/user/cart`                   | Empties the cart, keeps the cart row, clears `discount_id`. Idempotent; returns a `discountRemoved` notice when a coupon was attached.                            | 401, 500                                                                                                                              |
| `POST /api/user/cart/discount`            | Body `{ code }`. Applies or replaces the single coupon and returns the full cart payload. Off when `backend:discount` is OFF.                                      | 400 `DISCOUNT_NOT_FOUND`, 403 `DISCOUNT_DISABLED`, 409 discount validation codes, 401, 500                                              |
| `DELETE /api/user/cart/discount`          | Removes the applied coupon. Idempotent; always allowed. Returns the full cart payload.                                                                           | 401, 500                                                                                                                              |

Every mutation returns the **whole** cart (`{ ok, items, summary, pricing,
discount, discountRemoved }`), so the UI never needs a second fetch. Every
mutation also bumps `carts.updated_at` through `touchCart()`. Cart writes run in
a transaction that locks the cart row first (`lockCartRow()`), changes the line,
revalidates the coupon (`revalidateCartDiscount()`) and returns
`buildCartPayload()` with any notice.

`POST` and the positive-quantity `PATCH` run inside a transaction with the line
selected `FOR UPDATE`, so two tabs adding the same variant cannot oversell it.

The add/increment core lives in `addVariantToCart(conn, userId, variant, quantity)`
(`src/utils/Cart/cart.util.ts`): resolve the cart, read the line `FOR UPDATE`, apply
the min/max bounds, write the line, `touchCart()`. `POST /api/user/cart/items` calls
it, and so does `POST /api/user/wishlist/[variantId]/move-to-cart`, so a wishlist move
cannot drift from a normal cart add.

## Stock and availability

`CartItemView` carries both the cart quantity and the variant's live state:

- `available = status === "active" && units > 0`. A variant the manager hid
  (`product_variants.hide_stock = 1`) is unavailable even though its real stock
  count is untouched; the line stays in the list with the "not counted in your
  subtotal" badge.
- `units` is the variant's own number: `availableUnits()` returns
  `product_variants.stock`, and 0 when the variant is inactive or `hide_stock` is
  set. Options only describe the piece ("Set of 3") and never limit a sale. The
  rule lives in `src/utils/Cart/stockAvailability.util.ts` and is shared with the
  storefront, so a version the product page calls sold out cannot be added here.
- **Add / increment:** a missing or inactive variant is `409`; an active variant
  with `units <= 0` is `400 "Out of stock"`. Stock is **not** a quantity ceiling:
  a line may be taken past the stock count, because the maker reviews and
  approves every order before payment — only the variant's order limits bound it.
- **Update:** a positive quantity is bounded only by the 0–100 schema and the
  variant's order limits, not by stock. `0` is always allowed — a shopper must be
  able to remove a line whose variant was pulled.
- **Totals:** `cartTotals()` counts only `available` lines. Inactive and sold-out
  lines stay visible (greyed, with the reason) but add nothing to `itemCount`,
  `quantity` or `subtotal`.
- Neither stepper stops at `stock`. The product page stepper runs from
  `min_order_qty` to `max_order_qty` (100 when unset); the cart stepper does the
  same on an existing line.
- **Order limits are enforced.** `product_variants.min_order_qty` / `max_order_qty`
  (both optional, 1–100) are checked by `POST` (resulting line quantity) and by a
  positive `PATCH`, answering 400 `"Minimum order for this piece is N"` or
  `"You can order up to N of this piece at a time"`. With no maximum set the API
  ceiling is `MAX_CART_QUANTITY` (100) pieces per line. The steppers disable at the same bounds, so the
  API check is a guard, not the only line of defence.

## Bulk availability notice

When any _available_ line reaches `BULK_AVAILABILITY_THRESHOLD` (6 pieces, in
`src/utils/Cart/cartNotice.util.ts`), the cart shows an amber note above the order
summary for a large order: place it without hesitation, and if more pieces are
needed, contact the maker and that quantity is made and shipped as well. Nothing
is blocked — the stepper still runs to the variant's own maximum and the order
can be placed as is. The threshold, the copy and `needsAvailabilityNotice(items)`
live in that one client-safe util so wording and limit cannot drift apart.

Prices and stock are read from `product_variants` on every load; the cart stores
no price snapshot. An order will snapshot at checkout, not here.

## Photos

`loadCart()` follows `README_THUMBNAILS.md` §1: the variant's first photo
(`entity_type = 'product_variant'`, `file_purpose = 'product_variant_image'`,
`ORDER BY sort_order, created_at, id`), falling back to the product's first photo
(`entity_type = 'product'`), and `null` when neither exists. The page renders
the `Flower2` placeholder for `null`, like the rest of the storefront.

## Files

| File                                               | Role                                                                           |
| -------------------------------------------------- | ------------------------------------------------------------------------------ |
| `src/types/Cart.types.ts`                          | `CartItemView`, `CartSummary`, `CartResponse` (with `pricing`, `discount`, `discountRemoved`) |
| `src/utils/Cart/cart.util.ts`                      | `resolveUserCart`, `touchCart`, `loadCart`, `cartTotals`, `lockCartRow`, `buildCartPayload`, `emptyCartPayload` |
| `src/utils/Discount/discountValidation.util.ts`    | `applyDiscountToCart`, `removeDiscountFromCart`, `revalidateCartDiscount`, `validateDiscountForCart` |
| `src/app/api/user/cart/discount/route.ts`          | Coupon apply / remove endpoints                                                |
| `src/utils/Cart/stockAvailability.util.ts`         | `availableUnits`, `isBuyable`, `stockLevel` (pure, shared with the storefront) |
| `src/utils/zod/cart/cart.zod.ts`                   | `cartAddSchema`, `cartUpdateSchema`                                            |
| `src/app/api/user/cart/**`                         | Route handlers                                                                 |
| `src/app/[locale]/cart/page.tsx`                   | Thin route, `metadata.title = "Cart · Crafti Nagma"`                           |
| `src/app/(components)/Pages/CartClient.tsx`        | Cart UI                                                                        |
| `src/app/(components)/Navbar/CartBadge.tsx`        | Navbar count bubble                                                            |
| `src/app/(components)/Pages/CollectionProduct.tsx` | Add flow + login redirect + `addCart` consumer                                 |

## Client event

Mutations dispatch a browser event so the navbar badge stays in sync without a
shared store:

```ts
window.dispatchEvent(new CustomEvent("cart:updated"));
```

`CartBadge` fetches `GET /api/user/cart` on mount and on `cart:updated`. A guest
gets a 200 empty cart (quantity 0), which just hides the bubble — the `/cart`
link itself stays.

## Personalization on a cart line

Personalization settings live on each variant (`product_variants`):
`personalization_enabled`, `personalization_text_enabled`,
`personalization_date_enabled` and `personalization_required`. The manager edits
them at the end of the variant page. Enabled + `required` means at least one
filled value (text or date) is required before add to cart; with both styles on,
either one value or both is accepted.

- **Product page:** an active variant with personalization on shows a
  **Personalize your Product!** block directly above the Add to Cart row. The
  modal offers text (max 500 characters, trimmed) and/or a date-time picker (any
  date, browser-local pick, sent as ISO UTC). The draft is kept only in page
  memory per variant and is lost on refresh; a green tick marks a saved draft.
  Saving does not auto-submit Add to Cart.
- **Required variants:** clicking Add to Cart with no saved draft opens the modal
  automatically. The API (`POST /api/user/cart/items`) also validates every
  payload and answers 400 `PERSONALIZATION_REQUIRED` or
  `PERSONALIZATION_INVALID` when it is missing or does not satisfy the variant.
  After a successful add, that variant's draft and tick clear.
- **Collection card quick add:** a required-personalization variant redirects to
  its product page (with the variant selected) instead of adding from the card.
  Optional variants can still quick-add with no personalization.
- **Wishlist move-to-cart:** required-personalization variants answer 400
  `PERSONALIZATION_REQUIRED`; optional ones move with no personalization.
- **Cart page:** each personalized line shows the saved personalization card
  (text and/or formatted date-time) under the item details. Quantity edits keep
  it unchanged. Subtotal stays goods only; extra charges are added later by the
  manager on the order, never in the cart.
- **Place order:** `POST /api/user/orders` re-validates every line against the
  variant's current settings (409 `PERSONALIZATION_REQUIRED` /
  `PERSONALIZATION_INVALID` if a manager changed the rules after add) and copies
  the value into `order_items.personalization_data`. New order lines start with
  `order_items.personalization_status = 'pending'`; the personalization card on
  order cards shows the manager's decision (Pending, Accepted or Rejected), while
  cart lines have no status badge yet. See `README_MANAGER_ORDERS.md`.

## Out of scope

Guest carts (`session_id`) and cart → wishlist sync.
Orders and payments are covered in `README_PAYMENTS.md`. Wishlist → cart is a
one-way move in `POST /api/user/wishlist/[variantId]/move-to-cart`.
