# Discounts and coupons

Coupons are stored in MySQL, priced in integer paise, and applied to exactly one
money component per coupon: items subtotal, delivery fee or Razorpay fee. Only
one coupon can sit on a cart or an order at a time. The feature is behind the
`backend:discount` setting toggle (default OFF).

## Tables

| Table | Purpose |
| --- | --- |
| `discounts` | Coupon rules: code, component, value type and value, optional cap, conditions JSON, limits, window, priority, active flag |
| `discount_redemptions` | One row per order that used a coupon. Stores component amounts in paise, the frozen rule snapshot and the status |
| `discount_redemption_events` | Append-only status history: `from_status`, `to_status`, reason, created time |
| `discount_audit_logs` | Admin edits to discounts: `created`, `updated`, `activated`, `deactivated`, `deleted`, with old and new full rows |
| `carts.discount_id` | The coupon currently selected on the active cart, or `NULL` |

Migrations: `20261231120000001_discounts_table.sql` through
`20261231120000007_audit_logs_discount_entity.sql`. `LATEST_SCHEMA.sql` matches.

## Dimensions

| Dimension | Values |
| --- | --- |
| `applies_to` | `items_subtotal`, `delivery_fee`, `razorpay_fee` |
| `value_type` + `value` | `flat` + integer paise, or `percent` + basis points (10% = 1000, 100% = 10000) |
| `max_discount` | Paise cap for percent coupons, or `NULL` |
| `conditions` | JSON object validated against the condition registry. `{}` means everyone |
| Limits and window | `usage_limit`, `per_user_limit`, `starts_at`, `ends_at` (UTC), `is_active` |
| `priority` | Admin list ordering only |

Coupon codes are trimmed and upper-cased in the app; the column collation is
`utf8mb4_general_ci`.

## Calculation

Money never uses floats. Catalog and order rupee columns are converted at the
boundary with `parseDecimalToPaise()` (string-safe) and written back with
`paiseToRupeesDecimal()`.

`applyDiscount()` in `src/utils/Discount/applyDiscount.util.ts` is the single
calculation entry point:

1. Percent discount = `Math.floor(amountPaise * bps / 10000)`, then capped by
   `max_discount`. Flat discount = `value`. The result never exceeds the target
   component.
2. Items discount and delivery discount reduce `totalBeforeFeePaise`:
   `itemsSubtotalPaise + deliveryFeePaise + extraChargesPaise - itemsDiscountPaise - deliveryDiscountPaise`.
   Extra charges (personalization) are in the fee base but are never discounted.
3. The gross Razorpay fee is `Math.round(totalBeforeFeePaise * 236 / 10000)`
   (2% fee plus 18% GST on the fee).
4. A fee coupon is computed on that gross fee; the net fee is gross minus fee
   discount. The fee is never charged on itself.

Mapping to the existing rupee order columns:

- `orders.items_sub_total` and `orders.delivery_charges` store the gross
  amounts.
- `orders.discount` = items discount + delivery discount.
- `orders.razorpay_fee` = net fee (a fee coupon leaves `orders.discount = 0` and
  reduces this column).
- `orders.total_before_fee` and `orders.grand_total_fee_included` come straight
  from the paise breakdown.

`discount_redemptions` keeps the exact component amounts: `amount_before`,
`discount_amount` and `amount_after` in paise for the discounted component.

## Condition registry

`DISCOUNT_CONDITION_CHECKERS` in `src/utils/Discount/conditionCheckers.util.ts`
is the only source of allowed condition keys. Unknown keys or wrong value types
are rejected at admin save and again at runtime.

| Key | Value | Meaning | Re-checked on order edit |
| --- | --- | --- | --- |
| `newUserOnly` | boolean | Eligible only when the shopper has no order with `payment_status IN ('paid', 'refunded')` ever. A pending unpaid order still counts as new | No |
| `minSubtotal` | integer paise | Goods subtotal (gross, before discount) must be at least this amount | Yes |

The admin form builds its condition fields from the registry metadata, so no
other key can be entered.

## Cart flow

- `POST /api/user/cart/discount` with `{ code }` applies or replaces the cart's
  single coupon. When `backend:discount` is OFF it answers 403
  `DISCOUNT_DISABLED`. Invalid coupons return 409 with `DISCOUNT_INACTIVE`,
  `DISCOUNT_NOT_STARTED`, `DISCOUNT_EXPIRED`, `DISCOUNT_CONDITION_FAILED`,
  `DISCOUNT_NO_EFFECT`, `DISCOUNT_PAYABLE_TOO_LOW`, `DISCOUNT_USAGE_LIMIT_REACHED`
  or `DISCOUNT_USER_LIMIT_REACHED`; an unknown code or bad body returns 400
  `DISCOUNT_NOT_FOUND`. A failed apply keeps the old coupon.
- `DELETE /api/user/cart/discount` removes the coupon. Idempotent and allowed
  even when the toggle is OFF.
- Every cart response carries `pricing` (paise breakdown), `discount` (applied
  coupon or `null`) and `discountRemoved` (notice or `null`). `CartClient`
  renders totals from `pricing` and no longer computes delivery or calls
  `/api/user/checkout/razorpay-fee`.
- Cart reads and mutations revalidate the stored coupon. When it is no longer
  valid, or the toggle is OFF, the coupon is cleared and the response carries a
  `discountRemoved` notice that the client shows as an error toast.
- Clearing the cart clears `carts.discount_id` and returns a notice when a coupon
  was attached.
- Rate limit: `${API_USER}/cart/discount` allows 30 requests per 60 seconds,
  blocks for 5 minutes, with the default degraded fallback.

## Redemption lifecycle

`discount_redemptions.status` is one of `reserved`, `redeemed`, `released`,
`refunded`.

```
null -> reserved
reserved -> redeemed | released
redeemed -> refunded
```

| Trigger | Transition |
| --- | --- |
| Order placed (`POST /api/user/orders`) | `reserved` in the order transaction; the rule snapshot is frozen |
| Payment captured/verified (`applyCapturedPayment`) | `reserved -> redeemed` |
| Offline payment collected (`applyOfflinePayment`) | `reserved -> redeemed` |
| Shopper cancels a pending unpaid order | `reserved -> released` |
| Manager rejects an unpaid order | `reserved -> released` |
| Manager approves cancellation of an unpaid order | `reserved -> released` |
| Manager deletes the last item (order deleted) | `reserved -> released` |
| Shopper removes the coupon from a pending unpaid order | `reserved -> released` |
| Manual refund completed | `redeemed -> refunded` |

Each accepted transition inserts one `discount_redemption_events` row. Invalid
transitions are logged and ignored so payment capture never fails because of the
coupon ledger.

Usage limits (`usage_limit`, `per_user_limit`) count only `redeemed` rows. Cart
apply and cart revalidation enforce them. If the limit is reached while a coupon
is still stored on a cart, the next cart read or mutation removes it and returns
the usual `discountRemoved` notice; a fresh apply returns 409 with
`DISCOUNT_USAGE_LIMIT_REACHED` or `DISCOUNT_USER_LIMIT_REACHED` and the usage
message. They are also enforced when the shopper clicks Pay Now
(`POST /api/user/orders/[orderId]/pay`): if the coupon reached its limit, the
route answers 409 `DISCOUNT_UNAVAILABLE` with the reason, the shopper removes the
coupon with the cross on the order card (`DELETE /api/user/orders/[orderId]/discount`),
the order totals are recalculated without the discount, and Pay Now works again.
Order placement skips the limit check; the redemption stays `reserved` while the
order is open and unpaid.

## Order placement and manager edits

- `POST /api/user/orders` locks the cart row, reads `discount_id`, reserves the
  redemption inside the order transaction and writes the discounted rupee
  columns. When the toggle is OFF or the stored coupon fails validation, it
  clears the cart coupon and answers 409 `DISCOUNT_UNAVAILABLE` with `reason`,
  `message` and `discountCode`.
- `DELETE /api/user/orders/[orderId]/discount` removes the coupon only from an
  unpaid `pending` order, releases the reserved redemption and recalculates
  the order totals without a discount. An `accepted` order refuses coupon
  removal with 409 `ORDER_NOT_EDITABLE`, and the order card hides the remove
  cross once the order is accepted.
- Manager pending-order edits call `syncReservedRedemptionOnOrderEdit()` through
  `recalculateOrderTotals()`. The snapshot rule is applied to the new amounts:
  amount conditions (`minSubtotal`) are re-checked, user-history rules
  (`newUserOnly`) are skipped, and if a condition fails or the discount becomes
  zero the redemption is released and the discount is removed from the totals.

## Manager API and page

All routes require `requireManager()` (manager, admin and super_admin). The
page `/manager/discounts` lives under `/manager/*`, so managers, admins and
super admins can open it from the Store Manager menu section. There is no
duplicate admin page or admin API.

- `GET /api/manager/discounts` — list with `search` (code), `status`
  (`all | active | inactive`), `page`, `limit`. Ordered by
  `priority DESC, created_at DESC, id DESC`. Money values are paise; conditions
  are parsed objects.
- `POST /api/manager/discounts` — create. Code trimmed and upper-cased, conditions
  validated against the registry, window must end after it starts, percent value
  must be 1% to 100% (100 to 10000 bps) and may have a cap, flat value must
  not have a cap. `startsAt` and
  `endsAt` are accepted in India time (`Asia/Kolkata`) as
  `YYYY-MM-DD HH:MM:SS`; the API converts them to UTC before storage. Reads
  return the stored UTC values. Writes the row,
  one `discount_audit_logs` row (`created`) in the same transaction, and a
  best-effort `CREATE / DISCOUNT` row in `audit_logs`. Duplicate code returns
  400 on the `code` field.
- `GET /api/manager/discounts/[discountId]` — one discount or 404.
- `PATCH /api/manager/discounts/[discountId]` — partial update. Locks the row,
  validates the merged result, updates the row, writes a `discount_audit_logs`
  row (`updated`, `activated` or `deactivated`) with old and new full rows, and
  a best-effort `UPDATE` / `STATUS_CHANGED` general audit row. Existing carts
  pick up rule changes at their next revalidation; existing redemptions keep
  their snapshot.
- `DELETE /api/manager/discounts/[discountId]` — deletes only when no redemption
  exists for the coupon. Otherwise returns 409 `DISCOUNT_IN_USE`. Writes a
  `deleted` audit row with the old row and a best-effort `DELETE / DISCOUNT`
  general audit row. Discount audit rows stay after a hard delete.
- `GET /api/manager/discounts/reports` — per-discount report with optional
  `discountId`, `from`, `to` (`YYYY-MM-DD`, UTC; `to` includes the whole day).
  Counts `discount_redemptions` rows with `status = 'redeemed'` only:
  `totalUses`, `uniqueUsers`, `totalDiscountGivenPaise`, `grossAmountPaise`,
  `netAmountPaise`; `totals` sums uses, discount given, gross and net across the
  returned rows (not unique users).

Manager page: `/manager/discounts` renders
`src/app/(components)/Pages/Manager/ManagerDiscountsClient.tsx`. It shows snapshot
cards (total, active, redeemed uses, discount given), search, status filter,
discount cards with report metrics, per-discount report modal and delete
confirmation through `ConfirmDialog`. Each discount card has a copy icon on
the right and the coupon code itself is clickable; both copy the code to the
clipboard and show a toast, and the icon changes to a check mark for a moment.

The create/edit modal has a Form / Quiz mode toggle. Form mode shows every
field at once, with condition fields from the registry. Quiz mode asks one
question at a time on the same form state: component, value type, value (with
percent cap), coupon code (with an auto-suggestion from earlier answers),
eligibility, usage limits, schedule, then a review summary with the active
checkbox. Schedule questions ask for plain local date and time and do not
mention UTC; the API converts India time to UTC. Back moves to the previous
question; Next validates the answer and advances. The review step saves
through the same client validation and `POST` / `PATCH` calls as form mode.
Switching modes keeps every answer. Edit inputs show stored UTC values
converted back to India time.

## Order, invoice and payments surfaces

- Order loaders (`src/utils/Order/orders.util.ts`) attach the non-released
  redemption snapshot to `invoice.discountCode`, `invoice.discountAppliesTo` and
  `invoice.discountAmount` (rupees).
- The shared invoice dialog (`OrderInvoiceButton.tsx`) shows the coupon code on
  the Discount row, renders the discount amount as `-₹…`, and shows `FREE` in
  bold rose text whenever the delivery charge or Razorpay fee is zero (with the
  original charge struck through when a coupon reduced it).
- Admin payments (`GET /api/admin/payments`) returns the same coupon fields on
  each invoice and the transactions dialog shows them the same way.

## Toggle

`backend:discount` in `setting_toggle` (`Setting.service.ts`,
`setting.isBackendDiscount()`), default `false`, cached in Redis. When OFF:

- Applying a coupon returns 403 `DISCOUNT_DISABLED`.
- A stored cart coupon is revalidated and removed on the next cart read or
  mutation (with a notice).
- Order placement with a stored coupon returns 409 `DISCOUNT_UNAVAILABLE` and
  clears the cart coupon.
- Already-placed orders keep their discount and redemption.

## Tests

`npm run test:discount` runs `scripts/discount-check.mjs` (plain Node, no
database): money conversion, fee parity, percent/flat/cap/floor cases, calculation
order, grand total cases, zero-effect and payable floor, condition registry and
boundaries with a stub connection, redemption state machine and counted
statuses.

## Files

| File | Role |
| --- | --- |
| `src/types/Discount/discount.types.ts` | Shared discount, pricing, snapshot and report types |
| `src/utils/Discount/discount.constants.ts` | Paise/bps constants, allowed values and `USAGE_COUNTED_STATUSES` |
| `src/utils/Discount/money.util.ts` | `parseDecimalToPaise`, `paiseToRupeesDecimal`, `paiseToRupees`, fee math |
| `src/utils/Discount/conditionCheckers.util.ts` | Condition registry, validation and evaluation |
| `src/utils/Discount/applyDiscount.util.ts` | Central pricing calculation |
| `src/utils/Discount/discountValidation.util.ts` | Row loading, cart basis, validation, apply/remove/revalidate |
| `src/utils/Discount/discountRedemption.util.ts` | Reserve, transition, usage limit check, order edit sync, order coupon removal |
| `src/utils/Discount/discountReport.util.ts` | Redeemed-only report query |
| `src/utils/zod/discount/discount.zod.ts` | Apply/admin/report Zod schemas |
| `src/app/api/user/cart/discount/route.ts` | Cart coupon apply/remove |
| `src/app/api/user/orders/[orderId]/discount/route.ts` | Order coupon remove |
| `src/app/api/manager/discounts/**` | Manager CRUD and report routes |
| `src/app/[locale]/manager/discounts/page.tsx` | Manager route shell |
| `src/app/(components)/Pages/Manager/ManagerDiscountsClient.tsx` | Manager page UI |
| `scripts/discount-check.mjs` | Unit checks for calculation and edge cases |
