# 01 — Discount / Coupon System Implementation Plan

- Status: Draft for owner review. Nothing in this plan is implemented yet.
- Scope: Steps 1–9 of the discount system request, plus a final docs and verification step.
- Codebase: Crafti Nagma — Next.js 16.5.1 (App Router), TypeScript, Tailwind CSS 4, MySQL locally / TiDB Cloud in production, Upstash Redis, Razorpay, NextAuth v4, Zod v4, react-hot-toast, next-intl.
- Plan file: `src/assets/TODO/01-discount plan.md`.

## 0. Execution protocol

1. The owner reads this plan and answers the open questions in §7 (or says "use defaults").
2. Work runs step by step, 1 → 10.
3. After each step I report what changed and what checks ran, then wait for confirmation before the next step.
4. Every step follows the project rules:
   - No code comments anywhere.
   - Relative imports only, no `@/` alias.
   - Always `query()`, never `execute()`.
   - IDs from `generateULID("<prefix>")` at the call site.
   - UTC timestamps from `getCurrentDateTime()`.
   - Shared Zod schema per API input under `src/utils/zod/<area>/`.
   - One column per `ALTER`, no `AFTER` pointing at a new column, no transactions in migrations, append-only migration files, update `LATEST_SCHEMA.sql` in the same change.
   - `src/assets/docs` is read-only until the owner asks for the documentation update (Step 10).
   - Static checks: `npx tsc --noEmit`, `npx eslint <touched files>`, `npm run i18n:check` when messages change, `npm run test:discount` after Step 9.
   - Runtime testing (sign-in, applying coupons, paying, webhooks) is done by the owner. I do not start the dev server.

## 1. What exists now (facts the plan depends on)

### 1.1 Auth and guards

- NextAuth v4 with a `user_sessions` row per device.
- `src/utils/Auth/Auth.requireRole.util.ts` exports `requireAuth()` (any active user), `requireManager()`, `requireAdmin()` (admin and super_admin), `requireSuperAdmin()`, `requireOnlyRole()`.
- `src/proxy.ts` gates by path: `/api/user/*` needs a session, `/api/admin/*` needs admin+, `/admin/*` pages need manager+, `/manager/*` needs manager+. Rate limiting runs on every `/api/*` route except the excluded paths.
- `/admin/discounts` is already in `ADMIN_LINKS` (`src/app/(components)/Navbar/navLinks.ts`), so its API must use `requireAdmin()`.
- `/admin/discounts` page is currently a coming-soon placeholder (`src/app/[locale]/admin/discounts/page.tsx` → `AdminComingSoonPage`).

### 1.2 Cart

- Login-first, stored in MySQL. Tables: `carts (id, user_id, session_id, status, created_at, updated_at)` and `cart_items (id, cart_id, variant_id, quantity, personalization_data, created_at, updated_at)`.
- One active cart per user (`uq_carts_user_active`), resolved by `resolveUserCart()` in `src/utils/Cart/cart.util.ts`.
- No price snapshot in the cart. `loadCart()` reads live `product_variants.price` and `delivery_charges`.
- `cartTotals()` counts only available lines. Delivery is charged once: the highest variant delivery charge among available lines.
- Routes: `GET /api/user/cart`, `POST /api/user/cart/items`, `PATCH|DELETE /api/user/cart/items/[variantId]`, `DELETE /api/user/cart`. Every mutation returns the whole cart.
- `CartClient.tsx` already has a coupon input that only shows a "coming soon" toast. It computes delivery and goods total on the client and calls `POST /api/user/checkout/razorpay-fee` for a display-only fee quote.
- `emptyCartPayload()` is the single empty-cart shape used by guest reads and no-cart branches.

### 1.3 Orders and money

- All existing order money columns are `DECIMAL(10, 2)` in rupees: `orders.items_sub_total`, `delivery_charges`, `discount`, `razorpay_fee`, `total_before_fee`, `grand_total_fee_included`.
- Current formulas (`src/app/api/user/orders/route.ts`, `src/utils/Order/orderRecalculate.util.ts`):
  - `total_before_fee = items_sub_total + delivery_charges - discount + SUM(order_items.extra_charges)`
  - `razorpay_fee = calculateRazorpayFee(total_before_fee)` = 2% of the pre-fee total plus 18% GST on that fee, rounded to 2 decimals.
  - `grand_total_fee_included = total_before_fee + razorpay_fee`
- `orders.discount` is hardcoded to `0` at order placement.
- `POST /api/user/orders` locks cart lines `FOR UPDATE`, checks availability and personalization, inserts `orders` and `order_items`, snapshots categories, deletes cart items, commits.
- `orders` creation and manager review are separate from payment. A manager must accept an order before the shopper can pay.
- Payment: `POST /api/user/orders/[orderId]/pay` reserves a payment row and a 330-second lock, creates the Razorpay order for `grand_total_fee_included`, then finalizes. `POST /api/user/orders/[orderId]/verify` and `POST /api/public/webhooks/razorpay` both call `applyCapturedPayment()` (`src/utils/Payment/paymentState.util.ts`). The manager offline-payment route calls `applyOfflinePayment()` in the same file.
- `applyCapturedPayment()` locks the order row first, then the payment row. It is idempotent and handles duplicate captures.
- `applyFailedPayment()` never changes the order row. A failed payment attempt does not close the order; the shopper can try again.
- `cancel-payment` and `voidActivePayments()` end payment attempts, not the order.
- Order closing paths:
  - Shopper direct cancel of a pending unpaid order: `POST /api/user/orders/[orderId]/cancel`.
  - Manager status change to `rejected`: `PATCH /api/manager/orders/[orderId]`.
  - Manager approval of a cancellation request: `PATCH /api/manager/orders/[orderId]/cancel-request`.
  - Manager removes the last item of a pending order: `DELETE /api/manager/orders/[orderId]/items/[itemId]` deletes the order row.
- Manual refund completion: `PATCH /api/manager/cancellation-refunds/[orderId]` sets `orders.payment_status = 'refunded'` and marks captured payments refunded. Razorpay refund webhook events are ignored.
- Invoices, the invoice PDF, admin payments and order loaders all read the existing rupee columns. They must keep working unchanged.
- Manager edits to pending orders go through `recalculateOrderTotals()`, which keeps `orders.discount` fixed today.

### 1.4 Database and utilities

- Production TiDB Cloud, local MySQL. Migrations in `src/lib/Database/Migrations/`, runner `migration.runner.db.ts`.
- `src/lib/Database/Dump/LATEST_SCHEMA.sql` is the single readable schema.
- Manual indexes live in `src/lib/Database/Index/Indexing.ts`.
- `audit_logs.action` and `audit_logs.entity_type` are ENUM columns. Past migrations append values with `MODIFY COLUMN`.
- `src/services/AuditLog.service.ts` writes general audit rows.
- Redis is used for settings cache and rate limiting only. There is no general-purpose cache layer.
- Tests are plain Node scripts using `node:assert/strict` and `scripts/lib/loadServerModule.mjs` (`npm run test:audit`, `npm run test:ratelimit`). No Vitest or Jest is installed. Node is v24.

## 2. Decisions that resolve the ambiguity

The owner asked to be consulted on ambiguous points. The codebase answers most of them. These are the recommended answers. Say "use defaults" to accept all of them.

| #   | Topic                                | Recommended decision                                                                                                                                                                                                                                                                                                                                                                                                                    | Why                                                                                                                                                                                                            |
| --- | ------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | Money units vs existing schema       | New discount tables, calculation functions, redemption ledger and reports use integer paise. Existing order and product columns stay `DECIMAL(10, 2)` rupees. One adapter converts at the order boundary, using string-safe parsing. Percentages are basis points.                                                                                                                                                                      | The request says never use floats for money. Converting every existing money column and every invoice/payment/report consumer is a large unrelated rewrite with payment risk. The new domain is fully integer. |
| D2  | When a redemption is reserved        | At order placement (`POST /api/user/orders`), inside the same transaction that creates the order.                                                                                                                                                                                                                                                                                                                                       | The order total is fixed at placement and reviewed by a manager before payment. Reserving later (at Pay Now) would let the last use disappear after the discounted order already exists.                       |
| D3  | Payment failure / timeout release    | Release only when the order closes unpaid: shopper cancel, manager reject, approved cancellation request on an unpaid order, or deleting a pending order with its last item. A single failed attempt or the 5.5-minute payment lock timeout does not release, because the order stays open and payable. Paid orders that are rejected stay `redeemed` until the manual refund completes, then become `refunded`.                        | In this app a failed attempt is retryable and the order stays `accepted`. Releasing on one failed attempt would free the coupon while the same order can still be paid with the discount.                      |
| D4  | Statuses counted toward usage limits | `reserved`, `redeemed` and `refunded` count. `released` does not.                                                                                                                                                                                                                                                                                                                                                                       | A reserved slot must hold the last use during checkout. A refunded use was consumed and should not become reusable. Released means the order closed without payment.                                           |
| D5  | `newUserOnly` definition             | Eligible when the user has no order where `order_status NOT IN ('cancelled', 'rejected')` OR `payment_status IN ('paid', 'refunded')`. Cancelled or rejected unpaid orders do not count.                                                                                                                                                                                                                                                | Stops a shopper from placing several pending "new user" orders. A cancelled unpaid first order leaves the shopper new.                                                                                         |
| D6  | Mapping to existing order columns    | `orders.discount` = items discount + delivery discount (rupees). A `razorpay_fee` coupon leaves `orders.discount = 0` and reduces the stored `orders.razorpay_fee` (net fee). The redemption ledger keeps the exact component amounts in paise.                                                                                                                                                                                         | Both existing formulas stay true for all three components, so invoices, PDF, admin payments and refunds need no structural change.                                                                             |
| D7  | Admin delete                         | Refuse `DELETE` with 409 `DISCOUNT_IN_USE` when any redemption row exists. Use `is_active = false` to stop a coupon. Hard delete only when it was never redeemed.                                                                                                                                                                                                                                                                       | The ledger and snapshots must keep history.                                                                                                                                                                    |
| D8  | Rollout toggle                       | Add `backend:discount` to `BACKEND_SETTING_KEYS` (default `false`, cached in Redis) and a `setting.isBackendDiscount()` method. When off: applying a coupon returns 403 `DISCOUNT_DISABLED`; a stored cart coupon is removed on cart read; order placement with a stored coupon returns 409 `DISCOUNT_UNAVAILABLE` and clears it; already-placed orders keep their discount.                                                            | Matches the existing `backend:place_order` and `backend:payment` rollout pattern. Can be dropped if not wanted.                                                                                                |
| D9  | Cart totals authority                | `GET /api/user/cart` and every cart mutation return a server-computed `pricing` block in paise and the applied `discount`. `CartClient` renders that block and stops calling `/api/user/checkout/razorpay-fee`. The old endpoint stays for compatibility and uses the same central fee function.                                                                                                                                        | Client-computed totals cannot include coupon effects safely. Server-computed display and order placement then share one function.                                                                              |
| D10 | Lock order                           | Cart flows: cart row → cart lines → discount row → redemption/order rows. Order/payment flows: order row → payment row → redemption row. Manager edit flows: order row → redemption row.                                                                                                                                                                                                                                                | Matches the existing order-first lock order in payment code and avoids deadlocks.                                                                                                                              |
| D11 | Rounding                             | Percent discount is floored to whole paise: `Math.floor(amountPaise * bps / 10000)`, then capped. Razorpay fee is rounded to nearest paisa: `Math.round(basePaise * 236 / 10000)` (2% fee plus 18% GST on the fee = 236 bps of the base).                                                                                                                                                                                               | Never exceeds the stated percent. The fee formula matches the current `calculateRazorpayFee` to the paisa and replaces float math with integer math.                                                           |
| D12 | Condition keys                       | Conditions are validated against the checker registry at admin save and again at runtime. Unknown key or wrong value type is rejected. `{}` means everyone.                                                                                                                                                                                                                                                                             | A typo can never make a discount available to everyone.                                                                                                                                                        |
| D13 | `priority`                           | Stored and used for admin ordering only. Coupons never stack, so it has no calculation effect.                                                                                                                                                                                                                                                                                                                                          | Keeps the column meaningful now and ready for future auto-apply rules.                                                                                                                                         |
| D14 | Report definitions                   | `totalUses = COUNT(*)`, `uniqueUsers = COUNT(DISTINCT user_id)`, `totalDiscountGiven = SUM(discount_amount)`, `grossAmount = SUM(amount_before)`, `netAmount = SUM(amount_after)`, over `discount_redemptions` rows with `status = 'redeemed'` only. Gross and net are the discounted component amounts in paise.                                                                                                                       | Directly matches the ledger columns and the request. Refunded rows are excluded by the request.                                                                                                                |
| D15 | Snapshot and pending-order edits     | `discount_snapshot` freezes the rule at reservation. If a manager edits a pending order, the reserved redemption is recomputed from the snapshot against the new amounts. Amount conditions such as `minSubtotal` are re-checked; user-history rules such as `newUserOnly` declare `reevaluateOnOrderEdit: false` and are skipped. If a condition fails or the effect becomes zero, the coupon is released and the discount is removed. | Prevents discount > component and stale eligibility, without stripping a coupon because the shopper placed another order after reservation.                                                                    |

## 3. Discount model and pricing contract

### 3.1 Separate dimensions

| Dimension              | Values                                                               | Meaning                                                     |
| ---------------------- | -------------------------------------------------------------------- | ----------------------------------------------------------- |
| `applies_to`           | `items_subtotal`, `delivery_fee`, `razorpay_fee`                     | The one money component the discount reduces.               |
| `value_type` + `value` | `flat` + paise, `percent` + basis points                             | `percent`: 10% = 1000, 100% = 10000. `flat`: integer paise. |
| `max_discount`         | paise or `NULL`                                                      | Optional cap for percent discounts.                         |
| `conditions`           | JSON object                                                          | Eligibility rules. Empty object = everyone.                 |
| Limits and window      | `usage_limit`, `per_user_limit`, `starts_at`, `ends_at`, `is_active` | Global and per-user usage, UTC window, active flag.         |
| `priority`             | integer                                                              | Admin ordering only.                                        |

### 3.2 Central calculation (pure, paise only)

`applyDiscount(input)` is the one place that orders the calculation:

```ts
type DiscountRule = {
  appliesTo: "items_subtotal" | "delivery_fee" | "razorpay_fee";
  valueType: "flat" | "percent";
  value: number;
  maxDiscountPaise: number | null;
};

type PricingInput = {
  itemsSubtotalPaise: number;
  deliveryFeePaise: number;
  extraChargesPaise?: number;
  discount: DiscountRule | null;
};

type PricingBreakdown = {
  itemsSubtotalPaise: number;
  deliveryFeePaise: number;
  extraChargesPaise: number;
  itemsDiscountPaise: number;
  deliveryDiscountPaise: number;
  totalBeforeFeePaise: number;
  razorpayFeeGrossPaise: number;
  razorpayFeeDiscountPaise: number;
  razorpayFeeNetPaise: number;
  grandTotalPaise: number;
  appliedComponent: "items_subtotal" | "delivery_fee" | "razorpay_fee" | null;
  appliedAmountBeforePaise: number;
  appliedDiscountPaise: number;
  appliedAmountAfterPaise: number;
};
```

Calculation order:

1. `itemsDiscountPaise` = component discount on `itemsSubtotalPaise` when `appliesTo = items_subtotal`, else 0.
2. `deliveryDiscountPaise` = component discount on `deliveryFeePaise` when `appliesTo = delivery_fee`, else 0.
3. `totalBeforeFeePaise = itemsSubtotalPaise - itemsDiscountPaise + deliveryFeePaise - deliveryDiscountPaise + extraChargesPaise`.
4. `razorpayFeeGrossPaise` = `Math.round(totalBeforeFeePaise * 236 / 10000)`.
5. `razorpayFeeDiscountPaise` = component discount on `razorpayFeeGrossPaise` when `appliesTo = razorpay_fee`, else 0.
6. `razorpayFeeNetPaise = razorpayFeeGrossPaise - razorpayFeeDiscountPaise`.
7. `grandTotalPaise = totalBeforeFeePaise + razorpayFeeNetPaise`.

Component discount:

- `flat`: `min(value, componentPaise)`.
- `percent`: `min(Math.floor(componentPaise * value / 10000), maxDiscountPaise ?? Infinity, componentPaise)`.
- No result is negative. No discount exceeds its component. `appliedDiscountPaise` records the single coupon's effect and its component's before/after amounts for the ledger.

Other rules enforced by the validation service, not by the pure function:

- Conditions are checked against gross `itemsSubtotalPaise` before any discount.
- Zero effect (`appliedDiscountPaise === 0`, e.g. delivery is already free) is rejected before any redemption exists.
- A coupon that leaves `grandTotalPaise < 100` is rejected (`DISCOUNT_PAYABLE_TOO_LOW`), because Razorpay cannot take an amount below 100 paise.

### 3.3 Worked examples

| Coupon        | Inputs                                                                                                                  | Result                                                                                                                                                               |
| ------------- | ----------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `FREESHIP599` | items ₹599 (59900p), delivery ₹49 (4900p), applies_to `delivery_fee`, percent 10000 bps, condition `minSubtotal: 59900` | delivery discount 4900p, totalBeforeFee 59900p, fee 1414p (₹14.14), grand total 61314p (₹613.14). Subtotal 59899p fails `minSubtotal`. Delivery 0 fails zero-effect. |
| `SAVE10`      | items ₹3000 (300000p), delivery ₹0, applies_to `items_subtotal`, percent 1000 bps, max_discount ₹200 (20000p)           | items discount 20000p (cap), totalBeforeFee 280000p, fee 6608p, grand total 286608p (₹2866.08).                                                                      |
| Fee coupon    | items ₹10000, delivery ₹0, fee 23600p, applies_to `razorpay_fee`, flat ₹50 (5000p)                                      | fee discount 5000p, fee net 18600p, grand total 1000000 - 0 + 18600 paid as items + net fee.                                                                         |

### 3.4 Condition checker registry

One file owns all rules: `src/utils/Discount/conditionCheckers.util.ts`.

```ts
type DiscountConditionResult =
  | { ok: true }
  | { ok: false; code: string; details?: Record<string, number | string> };

type DiscountConditionContext = {
  conn: PoolConnection;
  userId: string;
  itemsSubtotalPaise: number;
  deliveryFeePaise: number;
  razorpayFeePaise: number;
  now: string;
};

type DiscountConditionChecker = {
  key: string;
  label: string;
  description: string;
  valueSchema: z.ZodTypeAny;
  adminField: { kind: "boolean" | "paise"; label: string };
  reevaluateOnOrderEdit: boolean;
  evaluate: (
    value: unknown,
    ctx: DiscountConditionContext,
  ) => Promise<DiscountConditionResult> | DiscountConditionResult;
};
```

- Registry object `DISCOUNT_CONDITION_CHECKERS` maps key → checker. `satisfies Record<string, DiscountConditionChecker>`.
- `validateDiscountConditions(conditions)` iterates the object's keys. Unknown key → `UNKNOWN_CONDITION`. Each value is checked by the checker's own `valueSchema`. Non-object or array → invalid. `{}` → valid.
- `evaluateDiscountConditions(conditions, ctx, { mode: "cart" | "order_edit" })` runs every checker. In `order_edit` mode it skips checkers with `reevaluateOnOrderEdit: false`.
- Adding a new rule later = append one entry to this registry. Admin UI fields, admin save validation, cart validation, order reservation and order-edit revalidation all read the same registry. No other file changes.
- Built-in checkers in this plan:
  - `newUserOnly`: boolean. When `true`, query `orders` for the user with `order_status NOT IN ('cancelled', 'rejected') OR payment_status IN ('paid', 'refunded')`; any row fails with code `NEW_USER_ONLY`. `reevaluateOnOrderEdit: false`.
  - `minSubtotal`: integer paise ≥ 0. Fails with `MIN_SUBTOTAL` when `ctx.itemsSubtotalPaise < value`. `reevaluateOnOrderEdit: true`.

### 3.5 Redemption state machine

| From       | To         | Trigger                                                                                                                                                                        | Event reason example                                                                                                 |
| ---------- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------- |
| none       | `reserved` | `POST /api/user/orders` succeeds with a coupon                                                                                                                                 | `Order placed`                                                                                                       |
| `reserved` | `redeemed` | Payment captured by verify or Razorpay webhook (`applyCapturedPayment`), or manager marks paid offline (`applyOfflinePayment`)                                                 | `Payment verified`, `Payment captured by webhook`, `Offline payment collected`                                       |
| `reserved` | `released` | Shopper direct cancel of pending order; manager sets `rejected` on an unpaid order; cancellation request approved on an unpaid order; pending order deleted with its last item | `Order cancelled by shopper`, `Order rejected by manager`, `Order cancellation approved`, `Order deleted by manager` |
| `redeemed` | `refunded` | Manual refund completed in `PATCH /api/manager/cancellation-refunds/[orderId]`                                                                                                 | `Manual refund completed`                                                                                            |

- `released` and `refunded` are terminal.
- Repeating the same status is an idempotent no-op with no new event row.
- An invalid transition (for example `released → redeemed`) is logged and ignored. It never fails a payment capture, because the money already moved.
- Every real status change inserts one `discount_redemption_events` row in the same transaction.
- `reserved`, `redeemed` and `refunded` rows count toward `usage_limit` and `per_user_limit`. `released` rows do not.
- `UNIQUE(order_id)` on `discount_redemptions` enforces one coupon per order at the database level.

### 3.6 Order column mapping

| Coupon applies to | `orders.discount` | `orders.razorpay_fee`           | `orders.total_before_fee`            | `orders.grand_total_fee_included` |
| ----------------- | ----------------- | ------------------------------- | ------------------------------------ | --------------------------------- |
| `items_subtotal`  | items discount    | fee on discounted pre-fee total | items - discount + delivery + extras | totalBeforeFee + fee              |
| `delivery_fee`    | delivery discount | fee on discounted pre-fee total | items + delivery - discount + extras | totalBeforeFee + fee              |
| `razorpay_fee`    | 0                 | gross fee - fee discount        | items + delivery + extras            | totalBeforeFee + net fee          |
| none              | 0                 | fee on pre-fee total            | items + delivery + extras            | totalBeforeFee + fee              |

The redemption row stores `applies_to`, `amount_before`, `discount_amount` and `amount_after` in paise for the one affected component. `discount_snapshot` stores the full discount row at reservation time: `id`, `code`, `appliesTo`, `valueType`, `value`, `maxDiscountPaise`, `conditions`, `usageLimit`, `perUserLimit`, `priority`, `startsAt`, `endsAt`, `isActive`, `snapshotAt`.

## 4. Step-by-step implementation

### Step 1 — SQL migrations

Draft DDL. Final files use execution-time timestamps and are split so one failed statement cannot leave a partial multi-table file:

- `..._discounts_table.sql`
- `..._discount_redemptions_table.sql`
- `..._discount_redemption_events_table.sql`
- `..._discount_audit_logs_table.sql`
- `..._cart_discount_id.sql`
- `..._audit_logs_discount_actions.sql`

```sql
CREATE TABLE discounts (
    id CHAR(40) NOT NULL PRIMARY KEY,
    code VARCHAR(64) NOT NULL COLLATE utf8mb4_general_ci,
    applies_to ENUM('items_subtotal', 'delivery_fee', 'razorpay_fee') NOT NULL,
    value_type ENUM('flat', 'percent') NOT NULL,
    value BIGINT UNSIGNED NOT NULL,
    max_discount BIGINT UNSIGNED DEFAULT NULL,
    conditions JSON NOT NULL,
    usage_limit INT UNSIGNED DEFAULT NULL,
    per_user_limit INT UNSIGNED DEFAULT NULL,
    priority INT NOT NULL DEFAULT 0,
    starts_at DATETIME DEFAULT NULL,
    ends_at DATETIME DEFAULT NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at DATETIME NOT NULL,
    updated_at DATETIME DEFAULT NULL,
    UNIQUE KEY uq_discounts_code (code),
    KEY idx_discounts_active_window (is_active, starts_at, ends_at)
);
```

```sql
CREATE TABLE discount_redemptions (
    id CHAR(40) NOT NULL PRIMARY KEY,
    discount_id CHAR(40) NOT NULL,
    user_id CHAR(40) NOT NULL,
    order_id CHAR(40) NOT NULL,
    applies_to ENUM('items_subtotal', 'delivery_fee', 'razorpay_fee') NOT NULL,
    amount_before BIGINT UNSIGNED NOT NULL,
    discount_amount BIGINT UNSIGNED NOT NULL,
    amount_after BIGINT UNSIGNED NOT NULL,
    discount_snapshot JSON NOT NULL,
    status ENUM('reserved', 'redeemed', 'released', 'refunded') NOT NULL DEFAULT 'reserved',
    created_at DATETIME NOT NULL,
    updated_at DATETIME DEFAULT NULL,
    UNIQUE KEY uq_discount_redemptions_order (order_id),
    KEY idx_discount_redemptions_discount_status (discount_id, status),
    KEY idx_discount_redemptions_user_discount (user_id, discount_id),
    KEY idx_discount_redemptions_status_created (status, created_at)
);
```

```sql
CREATE TABLE discount_redemption_events (
    id CHAR(40) NOT NULL PRIMARY KEY,
    redemption_id CHAR(40) NOT NULL,
    from_status ENUM('reserved', 'redeemed', 'released', 'refunded') DEFAULT NULL,
    to_status ENUM('reserved', 'redeemed', 'released', 'refunded') NOT NULL,
    reason VARCHAR(255) DEFAULT NULL,
    created_at DATETIME NOT NULL,
    KEY idx_discount_redemption_events_redemption_created (redemption_id, created_at)
);
```

```sql
CREATE TABLE discount_audit_logs (
    id CHAR(40) NOT NULL PRIMARY KEY,
    admin_id CHAR(40) NOT NULL,
    discount_id CHAR(40) NOT NULL,
    action VARCHAR(32) NOT NULL,
    old_values JSON DEFAULT NULL,
    new_values JSON DEFAULT NULL,
    created_at DATETIME NOT NULL,
    KEY idx_discount_audit_logs_discount_created (discount_id, created_at),
    KEY idx_discount_audit_logs_admin_created (admin_id, created_at)
);
```

```sql
ALTER TABLE carts ADD COLUMN discount_id CHAR(40) DEFAULT NULL;
```

```sql
ALTER TABLE audit_logs MODIFY COLUMN action ENUM(
    'CREATE',
    'UPDATE',
    'DELETE',
    'LOGIN',
    'LOGOUT',
    'ROLE_CHANGED',
    'STATUS_CHANGED',
    'ORDER_CREATED',
    'ORDER_STATUS_CHANGED',
    'ORDER_CANCELLED',
    'ORDER_CANCEL_REQUESTED',
    'ORDER_CANCEL_APPROVED',
    'ORDER_CANCEL_REJECTED',
    'PAYMENT_CAPTURED',
    'PAYMENT_FAILED',
    'PAYMENT_REFUNDED',
    'PAYMENT_DUPLICATE_CAPTURED',
    'CART_CONVERTED',
    'FILE_UPLOADED',
    'FILE_DELETED',
    'FILE_DELETION_STARTED',
    'FILE_DELETION_FAILED',
    'DISCOUNT_CREATED',
    'DISCOUNT_UPDATED',
    'DISCOUNT_DELETED'
) NOT NULL;
```

```sql
ALTER TABLE audit_logs MODIFY COLUMN entity_type ENUM(
    'USER',
    'CATEGORY',
    'PRODUCT',
    'VARIANT',
    'OPTION',
    'OPTION_VALUE',
    'PERSONALIZATION',
    'FEATURE',
    'CARE_INSTRUCTION',
    'GIFT_INCLUDED',
    'IMAGEKIT_FILE',
    'CART',
    'CART_ITEM',
    'ORDER',
    'ORDER_ITEM',
    'PAYMENT',
    'TAG',
    'SYSTEM',
    'PRODUCT_REVIEW',
    'GLOBAL_VALUE',
    'SUGGESTION',
    'DISCOUNT'
) NOT NULL;
```

Notes:

- `discounts` adds `created_at` and `updated_at` beyond the requested column list for list ordering and admin display.
- The `code` column uses `utf8mb4_general_ci` so codes are case-insensitive on TiDB, whose default collation is case-sensitive. The app also trims and uppercases codes before saving or looking them up.
- No foreign keys on the ledger tables. Integrity is enforced in the service layer. Admin delete is refused while redemptions exist. Ledger rows survive user or order deletion.
- All indexes are declared in the table definitions. `Indexing.ts` stays unchanged unless a later query review finds a real gap.
- Update `src/lib/Database/Dump/LATEST_SCHEMA.sql` with all four tables, the new `carts.discount_id` column and the new ENUM values.
- Seed discounts are not part of the migration. `SAVE10` and `FREESHIP599` are created through the admin API/UI (or an optional dev-only seed script if the owner wants one).

Acceptance: migrations run on local MySQL through the normal runner; `LATEST_SCHEMA.sql` matches; no migration file is edited after it runs.

### Step 2 — TypeScript types and centralized constants

New files:

- `src/utils/Discount/discount.constants.ts`
  - `PAISE_PER_RUPEE = 100`, `BASIS_POINTS_SCALE = 10000`.
  - `RAZORPAY_FEE_BPS = 200`, `RAZORPAY_GST_BPS = 1800`, `RAZORPAY_TOTAL_FEE_BPS = 236`.
  - `DISCOUNT_APPLIES_TO_VALUES`, `DISCOUNT_VALUE_TYPES`, `REDEMPTION_STATUSES`, `DISCOUNT_AUDIT_ACTIONS`.
  - `DISCOUNT_CODE_MAX_LENGTH = 64`, `REDEMPTION_REASON_MAX_LENGTH = 255`, `MAX_PERCENT_BPS = 10000`, `MIN_PAYABLE_PAISE = 100`.
  - `EMPTY_PRICING_BREAKDOWN` for empty cart responses.
- `src/utils/zod/discount/discount.zod.ts`
  - `applyCouponSchema`: `{ code: string, trim, uppercase, 2–64, /^[A-Z0-9][A-Z0-9_-]+$/ }`.
  - `adminDiscountCreateSchema`, `adminDiscountUpdateSchema`: full field validation with `conditions` accepted as `Record<string, unknown>` then validated by the registry function; `adminDiscountListQuerySchema`; `discountReportQuerySchema`.
  - Response types exported next to the schemas, per project rule.
- `src/types/Discount/discount.types.ts`
  - `DiscountAppliesTo`, `DiscountValueType`, `RedemptionStatus`, `DiscountAuditAction`.
  - `DiscountConditions`, `DiscountSnapshot`.
  - `CartPricingSummary`, `AppliedCartDiscount`, `CartDiscountNotice` (or these live in `Cart.types.ts` and are imported here).
  - `DiscountStatsItem`, `DiscountStatsResponse`.
- Update `src/types/Cart.types.ts`:
  - Add `pricing` (all paise fields from `PricingBreakdown`), `discount` (id, code, appliesTo, valueType, value, maxDiscountPaise, discountAmountPaise) or `null`, and `discountRemoved` (`{ reason, code, message }` or `null`).
  - Keep existing `items` and `summary` rupee fields unchanged for current UI pieces.
- Update `src/types/Order/Order.types.ts`:
  - Optional `discountCode: string | null` and `discountAppliesTo: DiscountAppliesTo | null` on the invoice block so old orders still parse.
  - Optional `discountApplied` on `PlaceOrderResponse`.
- Update `src/types/AuditLog/auditLog.types.ts`: add `DISCOUNT_CREATED`, `DISCOUNT_UPDATED`, `DISCOUNT_DELETED` to `AuditAction` and `DISCOUNT` to `AuditEntityType`.
- Update `src/services/Setting.service.ts`: add `BACKEND_DISCOUNT` to `BACKEND_SETTING_KEYS` (`backend:discount`, default `false`, `saveInRedis: true`) and `isBackendDiscount()`.

Acceptance: `npx tsc --noEmit` passes.

### Step 3 — Condition checker registry and `applyDiscount`

New files:

- `src/utils/Discount/money.util.ts`
  - `parseDecimalToPaise(value: string | number): number` — string-safe parser for `DECIMAL(10,2)` text such as `"599.00"` → `59900`; rounds number input to whole paise.
  - `paiseToRupeesDecimal(paise: number): string` — `"599.00"` for SQL `DECIMAL` writes; no float math.
  - `paiseToRupees(paise: number): number` — display/conversion for existing response shapes only.
  - `calculateRazorpayFeePaise(basePaise: number): number` — `Math.round(basePaise * 236 / 10000)`.
  - `formatPaiseToCurrency(paise: number): string` or a client-safe helper in `src/utils/Formator/formatCurrency.util.ts` (`formatPaise`) for React.
- `src/utils/Discount/conditionCheckers.util.ts` — registry as specified in §3.4, including `validateDiscountConditions()` and `evaluateDiscountConditions()`.
- `src/utils/Discount/applyDiscount.util.ts` — pure `applyDiscount(input)` and `hasDiscountEffect(result)` exactly as specified in §3.2.

Changed files:

- `src/utils/Order/orderInvoice.util.ts`: `calculateRazorpayFee(base)` delegates to `calculateRazorpayFeePaise(parseDecimalToPaise(base))` and returns rupees, keeping the existing signature and result for every caller. The constants move to `discount.constants.ts` or are imported from it.
- `src/app/api/user/checkout/razorpay-fee/route.ts`: uses `calculateRazorpayFee` (already delegated) so its numbers match order placement.

Acceptance: `npx tsc --noEmit`, `npx eslint` on touched files, and a quick parity check of `calculateRazorpayFee` against old expected values (₹10,000 → ₹236, ₹599 → ₹14.14).

### Step 4 — Server-side validation service

New file: `src/utils/Discount/discountValidation.util.ts`.

Functions:

- `normalizeDiscountCode(code: string): string`.
- `loadCartPricingBasis(conn, cartId)` → `{ itemsSubtotalPaise, deliveryFeePaise, hasAvailableLines }`.
  - Reads `cart_items` joined to `product_variants` with the same availability rule as `loadCart()` (`effectiveStockSql`, `availableUnits`, active status, not hidden).
  - Line total: `parseDecimalToPaise(price) * quantity` (integer multiply).
  - Delivery: highest `parseDecimalToPaise(delivery_charges)` among available lines, once per order.
- `validateDiscountForCart(conn, { userId, basis, discount, now, mode, skipLimitCheck? })` → typed `{ ok: true, discount, pricing }` or `{ ok: false, reason, message, details }`.
  - Checks: active flag (`DISCOUNT_INACTIVE`), start/end window in UTC (`DISCOUNT_NOT_STARTED`, `DISCOUNT_EXPIRED`), conditions via `evaluateDiscountConditions` (`DISCOUNT_CONDITION_FAILED`), calculation via `applyDiscount`, zero effect (`DISCOUNT_NO_EFFECT`), payable floor (`DISCOUNT_PAYABLE_TOO_LOW`), global and per-user limit counts unless skipped (`DISCOUNT_USAGE_LIMIT_REACHED`, `DISCOUNT_USER_LIMIT_REACHED`).
  - Limit counts use statuses `('reserved', 'redeemed', 'refunded')`.
  - Parses `conditions` whether mysql2 returns an object or a JSON string.
- `applyDiscountToCart(pool, userId, rawCode)`:
  - Normalize code, read the discount by code.
  - Transaction: lock the user's active cart row `FOR UPDATE` (create the active cart first only if needed; an empty cart gives `DISCOUNT_NO_EFFECT`).
  - Load basis, validate the new coupon. An invalid new coupon leaves the existing coupon untouched.
  - On success update `carts.discount_id` and `touchCart()`, commit.
  - Cacheable result: updated cart payload built by `buildCartPayload()`.
- `removeDiscountFromCart(pool, userId)`:
  - Transaction: lock cart row, set `carts.discount_id = NULL`, `touchCart()`, commit. Idempotent when no coupon is applied.
- `revalidateCartDiscount(conn, { cartId, userId, now, mode })`:
  - Locks the cart row and reads `discount_id`.
  - No coupon → `{ notice: null }`.
  - Coupon present → load basis and validate. If the feature toggle is off or validation fails: set `carts.discount_id = NULL` inside the caller's transaction and return a notice `{ reason, code, message, discountCode }`. Otherwise return `{ notice: null }`.
  - Used inside every cart mutation, inside cart reads, and at order placement (where failure returns 409 instead of silently charging a different total).

Rule: minimum-subtotal is checked against gross `itemsSubtotalPaise`, before any discount.

Rule: a coupon with zero effect is always rejected; it never creates a redemption and never consumes a usage slot.

Acceptance: `npx tsc --noEmit` and `eslint` pass. No route changes yet.

### Step 5 — Redemption service, transactions, locking, lifecycle hooks

New file: `src/utils/Discount/discountRedemption.util.ts`.

Pure helper:

- `canTransitionRedemption(from: RedemptionStatus | null, to: RedemptionStatus): boolean` implements the state machine table in §3.5. Used by tests and by the DB helpers.

DB helpers (all run on the caller's `PoolConnection` inside its transaction):

- `buildDiscountSnapshot(discountRow, now)` → JSON-ready snapshot object.
- `reserveRedemptionForOrder(conn, { discountId, userId, orderId, basis, now })`:
  1. `SELECT ... FROM discounts WHERE id = ? LIMIT 1 FOR UPDATE` — the row lock serializes concurrent checkouts for the same coupon.
  2. Re-validate the live discount: active, window, conditions, calculation, zero effect, payable floor, then count global usage and per-user usage with the same connection. Two simultaneous checkouts cannot both take the last use.
  3. Insert `discount_redemptions` (`id = generateULID("red")`, status `reserved`, paise amounts, snapshot) and one `discount_redemption_events` row (`id = generateULID("rde")`, `from_status = NULL`, `to_status = 'reserved'`, reason `Order placed`).
  4. Return `{ ok: true, redemptionId, pricing }` or `{ ok: false, reason, message }`.
- `selectRedemptionForUpdate(conn, orderId)` → row or `null`.
- `markRedemptionRedeemed(conn, { orderId, reason, now })`:
  - Lock redemption by `order_id`. `reserved → redeemed` with `updated_at` and one event row. Same-state is a no-op. Other states are logged and ignored, never thrown.
- `releaseRedemption(conn, { orderId, reason, now })`:
  - Lock redemption by `order_id`. `reserved → released` with event row. `redeemed`, `released`, `refunded` are no-ops.
- `markRedemptionRefunded(conn, { orderId, reason, now })`:
  - Lock redemption by `order_id`. `redeemed → refunded` with event row. Idempotent when already `refunded`.
- `syncReservedRedemptionOnOrderEdit(conn, { orderId, userId, itemsSubtotalPaise, deliveryFeePaise, extraChargesPaise, now })`:
  - Lock redemption by `order_id`. Only `reserved` rows qualify.
  - Rebuild the rule from `discount_snapshot` (never from the live discount row).
  - Re-run conditions in `order_edit` mode (amount rules only; `newUserOnly` is skipped).
  - Recompute with `applyDiscount()` including extra charges in the fee base.
  - If a condition fails or the effect is zero: release the redemption (`reserved → released`, reason `Order edited: coupon no longer applies`) and return pricing without a coupon.
  - Otherwise update the redemption's `amount_before`, `discount_amount`, `amount_after`, `updated_at` and return the new pricing. No event row is written for an amount change because the status did not change.

Wiring into existing flows:

1. `POST /api/user/orders` (`src/app/api/user/orders/route.ts`):
   - Lock the cart row `FOR UPDATE` and read `discount_id` before locking cart lines.
   - Compute line totals and delivery in paise from the locked variant rows.
   - If `discount_id` is set: call `reserveRedemptionForOrder()`. On failure, clear `carts.discount_id`, commit only that cleanup, and answer 409 `DISCOUNT_UNAVAILABLE` with `{ reason, message, discountCode }` so the client can refresh totals. On success use the returned pricing.
   - Without a coupon use `applyDiscount({ ..., discount: null })`.
   - Convert paise to `DECIMAL` strings for the existing order columns using the mapping in §3.6. Insert the order and items, delete cart items, set `carts.discount_id = NULL`, touch the cart, commit.
   - Extend the response with `discountApplied` when a coupon was used. Keep existing fields.
2. `applyCapturedPayment()` (`src/utils/Payment/paymentState.util.ts`):
   - In the normal capture path only (not the duplicate-capture path), before commit call `markRedemptionRedeemed(conn, { orderId, reason: source === "verify" ? "Payment verified" : "Payment captured by webhook", now })`.
   - This single hook covers `POST /verify`, the Razorpay `payment.captured`/`order.paid` webhook, and keeps both idempotent because the transition is idempotent.
3. `applyOfflinePayment()` (same file): before commit call `markRedemptionRedeemed(conn, { orderId, reason: "Offline payment collected", now })`.
4. `applyFailedPayment()` and `cancel-payment`: no redemption change. The order is still open and payable.
5. Shopper direct cancel (`src/app/api/user/orders/[orderId]/cancel/route.ts`): after updating the order to `cancelled`, call `releaseRedemption(conn, { orderId, reason: "Order cancelled by shopper", now })`.
6. Manager order status (`src/app/api/manager/orders/[orderId]/route.ts`): on a move to `rejected`, when the order is not paid/refunded, call `releaseRedemption(conn, { orderId, reason: "Order rejected by manager", now })`.
7. Cancellation request approval (`src/app/api/manager/orders/[orderId]/cancel-request/route.ts`): in `cancelOrder()`, when the order is not paid/refunded, call `releaseRedemption(conn, { orderId, reason: "Order cancellation approved", now })`. Paid orders stay `redeemed`.
8. Pending order item delete (`src/app/api/manager/orders/[orderId]/items/[itemId]/route.ts`): when the last item removes the order, call `releaseRedemption(conn, { orderId: order.id, reason: "Order deleted by manager", now })` in the same transaction.
9. `recalculateOrderTotals()` (`src/utils/Order/orderRecalculate.util.ts`):
   - Accept the locked order's `id` and `user_id`, read aggregate totals in paise, call `syncReservedRedemptionOnOrderEdit()`, and apply the returned pricing:
     - `orders.items_sub_total`, `delivery_charges` as gross values.
     - `orders.discount` = items + delivery discount.
     - `orders.total_before_fee` = pricing total including extra charges.
     - `orders.razorpay_fee` = net fee.
     - `orders.grand_total_fee_included`.
   - Return updated invoice values so manager cards refresh.
10. Refund completion (`src/app/api/manager/cancellation-refunds/[orderId]/route.ts`): after updating order and payments, call `markRedemptionRefunded(conn, { orderId, reason: "Manual refund completed", now })` before commit. Also return the current status early when already refunded without touching the ledger.

Reconciliation note: a reserved redemption can stay `reserved` for as long as its order is open and unpaid. No automatic order expiry exists today. A small reconciliation function/job that releases `reserved` rows whose order is missing or already `cancelled`/`rejected` is listed as a follow-up, not built in this pass unless requested.

Acceptance: `npx tsc --noEmit` and `eslint` pass. Order placement, capture, cancel, reject, delete, edit and refund paths compile with the hooks in place.

### Step 6 — Cart coupon API routes, cart UI, Razorpay integration checks

New route: `src/app/api/user/cart/discount/route.ts`.

- `POST` — apply or replace the cart's single coupon.
  - Guard `requireAuth()`.
  - Body validated by `applyCouponSchema`.
  - If `setting.isBackendDiscount(pool)` is off → 403 `DISCOUNT_DISABLED`.
  - Calls `applyDiscountToCart()`. Success returns `200` with the full cart payload (`discount`, `pricing`, legacy `items`/`summary`, `discountRemoved: null`).
  - Failures use `apiError(status, code, message)`:
    - 400 `DISCOUNT_NOT_FOUND` for an unknown code or bad body.
    - 409 `DISCOUNT_INACTIVE`, `DISCOUNT_NOT_STARTED`, `DISCOUNT_EXPIRED`, `DISCOUNT_CONDITION_FAILED`, `DISCOUNT_NO_EFFECT`, `DISCOUNT_USAGE_LIMIT_REACHED`, `DISCOUNT_USER_LIMIT_REACHED`, `DISCOUNT_PAYABLE_TOO_LOW`.
  - Applying a new valid coupon replaces `carts.discount_id`. Applying an invalid coupon keeps the old coupon.
- `DELETE` — remove the applied coupon. Idempotent. Always allowed (even when the feature toggle is off). Returns the full cart payload.

Changed cart files:

- `src/utils/Cart/cart.util.ts`:
  - Add `lockCartRow(conn, cartId)`.
  - Add `buildCartPayload(conn, { cartId, userId, now, notice })`: loads items, computes legacy `summary`, resolves the applied discount and pricing via the discount service, and returns the extended `CartResponse`.
  - Update `emptyCartPayload()` to include `discount: null`, `pricing: EMPTY_PRICING_BREAKDOWN`, `discountRemoved: null`.
- `GET /api/user/cart`:
  - Guest: extended empty payload.
  - Signed in: resolve cart; for an applied coupon run revalidation (removing it and capturing a notice when invalid or when the toggle is off); return `buildCartPayload()`.
- `POST /api/user/cart/items`:
  - Inside the existing transaction, lock the cart row, add the line, call `revalidateCartDiscount()`, commit, then return `buildCartPayload()` with any notice. When the coupon is removed, the response still succeeds and carries `discountRemoved`.
- `PATCH /api/user/cart/items/[variantId]` and `DELETE /api/user/cart/items/[variantId]`:
  - Wrap the write in one transaction that locks the cart row, updates/deletes the line, touches the cart, revalidates the coupon, commits, and returns `buildCartPayload()` with any notice. The quantity `0` path joins the same flow.
- `DELETE /api/user/cart`:
  - Clears items, sets `discount_id = NULL`, touches the cart. If a coupon was applied, the payload carries a notice (the client toasts it).

Changed client: `src/app/(components)/Pages/CartClient.tsx`.

- Remove the "coming soon" toast and wire the existing coupon box to `POST /api/user/cart/discount`.
- Add an applied-coupon row: code, component label, discount amount, and a remove button that calls `DELETE /api/user/cart/discount`.
- Render the summary from `cart.pricing` (paise → `formatPaise`): Items subtotal, Delivery fee, discount row for the affected component when greater than zero, Razorpay fee (net), Grand total. Show the gross fee struck through only if a fee discount exists (`razorpayFeeGrossPaise > razorpayFeeNetPaise`).
- Stop calling `POST /api/user/checkout/razorpay-fee`; stop computing delivery and totals on the client.
- Add one `applyCartResponse(next)` helper used by load, quantity updates, remove, clear, apply and remove: sets the cart, dispatches `cart:updated`, and calls `toast.error(next.discountRemoved.message)` when `discountRemoved` is set.
- Busy states for apply/remove; success toast on apply; server error message via `getApiErrorMessage`.
- Use existing `formatPaise` helper; no inline money formatting.

Other changes:

- `src/proxy.ts`: add a rule above the generic `API_USER` rule for `${API_USER}/cart/discount` with `maxRequests: 30`, `windowMs: 60_000`, `blockTimeMs: 5 * 60_000` (degraded fallback), to slow coupon-code guessing.
- `src/i18n/messages/en.json` and `hi.json`: add cart keys for applied coupon, remove, discount labels per component, removed notice, apply success/failure. Replace the now-unused `couponComingSoon` where needed and keep existing keys that other screens use.
- Payment integration check: no direct edits in `src/app/api/public/webhooks/razorpay/route.ts` or `verify/route.ts`; both call `applyCapturedPayment()`, which now redeems the coupon in the same transaction. The webhook still answers 200 on a valid event and 500 on a database failure. Refund webhook events stay ignored. `applyFailedPayment` and `cancel-payment` leave the reservation intact.

Acceptance: `npx tsc --noEmit`, `eslint`, `npm run i18n:check`. Owner manually checks apply, replace, remove, cart-change auto-removal toast, and placement.

### Step 7 — Admin CRUD for discounts with audit logging

Routes (all guarded by `requireAdmin()`):

- `src/app/api/admin/discounts/route.ts`
  - `GET`: list with `search` (code), `status` (`all` | `active` | `inactive`), `page`, `limit`. Ordered by `priority DESC, created_at DESC, id DESC`. Returns `discounts`, `pagination`, `query`. Money values in paise; conditions parsed.
  - `POST`: create. Validate with `adminDiscountCreateSchema` plus `validateDiscountConditions()`. Code trimmed and uppercased. `value` must be an integer > 0; for `percent` it must be ≤ 10000 and `max_discount` is allowed; for `flat` `max_discount` must be `null`. `starts_at`/`ends_at` are UTC SQL timestamps; when both exist `ends_at > starts_at`. `per_user_limit` and `usage_limit` are positive integers or `null`. In one transaction: insert `discounts` (`generateULID("dsc")`, timestamps), insert `discount_audit_logs` (`generateULID("dal")`, `action = 'created'`, `old_values = NULL`, `new_values` = full row). Catch `ER_DUP_ENTRY` as 400 field error on `code`. After commit write a best-effort general audit row `CREATE` / `DISCOUNT` through `auditLog.log()`.
- `src/app/api/admin/discounts/[discountId]/route.ts`
  - `GET`: one discount or 404.
  - `PATCH`: partial update. Validate ids (10–40 chars). Lock the row `FOR UPDATE`, merge the patch with the current row, validate the merged result with the same rules and condition registry. In one transaction: update `discounts` with `updated_at`; insert `discount_audit_logs` with `action` = `activated`, `deactivated`, or `updated` (`old_values` and `new_values` full rows). `ER_DUP_ENTRY` → 400. After commit write a best-effort general audit row (`UPDATE` or `STATUS_CHANGED` / `DISCOUNT`). Existing carts pick up rule changes at their next revalidation. Existing redemptions keep their snapshot.
  - `DELETE`: lock the row. Count `discount_redemptions` for this id; if greater than 0 → 409 `DISCOUNT_IN_USE` with a message to deactivate instead. Otherwise delete the row and insert one `discount_audit_logs` row (`action = 'deleted'`, `old_values` full row, `new_values = NULL`) in the same transaction. After commit write a general `DELETE` / `DISCOUNT` audit row. Audit log rows of the discount stay for history.

Validation constants: `DISCOUNT_AUDIT_ACTIONS = ["created", "updated", "activated", "deactivated", "deleted"]`. `discount_audit_logs.action` is `VARCHAR(32)` validated against this list so future action names do not need an ENUM migration.

Admin page:

- Replace `src/app/[locale]/admin/discounts/page.tsx` body with a thin server route (`metadata.title = "Discounts · Crafti Nagma"`) that renders `src/app/(components)/Pages/Admin/AdminDiscountsClient.tsx`.
- Client page: header, refresh, snapshot cards (total, active, total redeemed uses, total discount given), search box with existing debounced search pattern, list of discounts, create/edit modal, delete confirmation via `ConfirmDialog`.
- Form fields: code, applies_to, value_type, value (entered in rupees for flat, percent for percent, converted to paise/bps), max_discount (rupees, percent only), starts_at/ends_at, usage_limit, per_user_limit, priority, is_active, and condition fields generated from `DISCOUNT_CONDITION_CHECKERS` metadata (`newUserOnly` checkbox, `minSubtotal` rupees input converted to paise). Unknown keys cannot be entered.
- Use existing shared UI helpers (`PageWrapper`, `SectionDivider`, `SectionEyebrow`, `ConfirmDialog`, `CustomLoader`, `ErrorState`, `inputClass`, `useDebouncedValue`) and `lucide-react` icons. No emojis. No comments.
- i18n: add `admin.discounts.*` keys in `en.json` and `hi.json`.
- Page access stays consistent with `/admin/payments`: the proxy lets manager+ open `/admin/*` pages, nav shows the link to admins, and every API refuses a manager with 403.

Acceptance: `npx tsc --noEmit`, `eslint`, `npm run i18n:check`. Owner manually checks create, edit, duplicate code, invalid condition key, deactivate, delete blocked when redeemed, and both audit tables.

### Step 8 — Reporting query and API

New file: `src/utils/Discount/discountReport.util.ts` exporting `loadDiscountStats(conn, { discountId?, from?, to? })`.

Query (only `redeemed` rows count):

```sql
SELECT d.id AS discount_id,
       d.code,
       d.applies_to,
       d.value_type,
       d.value,
       d.max_discount,
       d.is_active,
       COUNT(r.id) AS total_uses,
       COUNT(DISTINCT r.user_id) AS unique_users,
       COALESCE(SUM(r.discount_amount), 0) AS total_discount_given,
       COALESCE(SUM(r.amount_before), 0) AS gross_amount,
       COALESCE(SUM(r.amount_after), 0) AS net_amount
  FROM discounts d
  LEFT JOIN discount_redemptions r
    ON r.discount_id = d.id
   AND r.status = 'redeemed'
 WHERE (? IS NULL OR d.id = ?)
   AND (? IS NULL OR r.created_at >= ?)
   AND (? IS NULL OR r.created_at < ?)
 GROUP BY d.id, d.code, d.applies_to, d.value_type, d.value, d.max_discount, d.is_active
 ORDER BY d.priority DESC, d.code ASC
```

Notes:

- `GROUP BY` lists every non-aggregated column, so it is safe under `ONLY_FULL_GROUP_BY`.
- `from` and `to` are optional UTC date bounds; `to` is exclusive next-day UTC to include the whole day. Passed as bound parameters, never interpolated.
- All `COUNT`/`SUM` values arrive as strings and are converted with `Number()`.
- Metrics in paise: `totalDiscountGivenPaise`, `grossAmountPaise`, `netAmountPaise`; integers: `totalUses`, `uniqueUsers`. `grossAmountPaise - netAmountPaise = totalDiscountGivenPaise` for each discount row.
- When a date filter is supplied, discounts with no redeemed rows in range still appear with zeros because it is a `LEFT JOIN` with the date condition in the join condition as written above. If only matched discounts are wanted, move the date predicates into the `WHERE` clause.

API: `src/app/api/admin/discounts/reports/route.ts`.

- `GET`, `requireAdmin()`.
- Query: optional `discountId`, `from`, `to` via `discountReportQuerySchema`.
- Returns `{ ok: true, generatedAt, query, stats, totals }`. `totals` sums uses, discount given, gross and net across the returned rows; it does not sum unique users because a user can use several discounts.
- Static segment `reports` resolves before `[discountId]`, so no route conflict.
- Admin page consumes this endpoint to show per-discount uses, unique users, discount given, gross and net next to each discount and in the summary cards.

Acceptance: `npx tsc --noEmit`, `eslint`. Owner checks numbers against a known redeemed test order.

### Step 9 — Unit tests for calculation and edge cases

Existing test setup is plain Node scripts with `loadServerModule` from `scripts/lib/loadServerModule.mjs`. Add `"test:discount": "node scripts/discount-check.mjs"` to `package.json` and create `scripts/discount-check.mjs` following the `audit-gap-check.mjs` style (`node:assert/strict`, `ok`/`FAIL` lines, exit 1 on failure, no comments).

Test cases:

1. Money conversion: `"599.00"` → 59900, `"0.01"` → 1, `"19.99"` → 1999, `"1234.56"` → 123456; `paiseToRupeesDecimal` round trips; large values stay exact.
2. Razorpay fee: ₹10,000 → 23600 paise; ₹599 → 1414 paise; ₹1 → 2 paise; ₹0 → 0; parity with the existing `calculateRazorpayFee` for a spread of bases.
3. `SAVE10`: 10% (1000 bps) of 150000p → 15000p; 300000p capped at 20000p; 100p → 10p.
4. `FREESHIP599`: 100% of delivery 4900p → 4900p; delivery 0 → discount 0 (zero effect); subtotal check is against gross subtotal before discount.
5. Flat discount never exceeds the component: flat 50000p on delivery 4900p → 4900p.
6. Percent never exceeds component: 100% of 12345p → 12345p; 9999 bps floors correctly; no float artifacts.
7. Order of calculation: items discount and delivery discount reduce `totalBeforeFee`; fee is computed on the reduced `totalBeforeFee` (plus extra charges when present); fee coupon is computed on that gross fee; fee discount never exceeds the fee.
8. Grand total: items discount, delivery discount, fee discount and no-coupon cases; extra charges included in the fee base but never discounted.
9. Zero-effect detection for each component (subtotal 0, delivery 0, fee 0) and payable floor (`grandTotalPaise < 100` flagged by the service).
10. Conditions: empty object passes; unknown key rejected without evaluating; wrong value type rejected; `minSubtotal` boundary (59900 passes, 59899 fails); `newUserOnly` with a stub connection returning a prior paid order (fails) and with no rows (passes); `newUserOnly: false` passes without querying; order-edit mode skips `newUserOnly` and re-checks `minSubtotal`.
11. State machine: allowed transitions (`null → reserved`, `reserved → redeemed`, `reserved → released`, `redeemed → refunded`) and rejected transitions (`released → redeemed`, `refunded → redeemed`, `reserved → refunded`, `redeemed → released`).
12. Locking/limit logic: if split into a pure helper for counted statuses, test that `reserved`, `redeemed`, `refunded` count and `released` does not.

Tests never touch the real database. Pure functions are imported through `loadServerModule`; DB-dependent checkers receive a small stub connection object with a `query` method.

Acceptance: `npm run test:discount` passes with exit 0.

### Step 10 — Documentation and final verification

Only after the owner approves documentation edits (the docs folder is read-only otherwise):

- Add `src/assets/docs/Project_Based/README_DISCOUNTS.md` covering tables, dimensions, calculation order, condition registry, redemption state machine, endpoints, admin page, reporting and test command.
- Update `README_CART.md` (coupon on cart, extended response, revalidation notice, server pricing).
- Update `README_PAYMENTS.md` (discount components, fee netting, redemption hooks on capture/offline payment, refund).
- Update `README_RAZORPAY_WEBHOOKS.md` (capture redeems; failure/timeout does not release; refunds manual).
- Update `README_MANAGER_ORDERS.md` (pending edit revalidates the reserved coupon; rejection and last-item delete release; refund marks refunded).
- Update `src/lib/Database/README.md` only if a new migration rule is discovered (not expected).

Final verification:

- `npx tsc --noEmit`
- `npx eslint` on every touched file
- `npm run i18n:check`
- `npm run test:discount`
- Owner manual checklist:
  - Apply `SAVE10` and `FREESHIP599`; try an invalid code, an expired code, an unmet minimum, and a free-delivery zero-effect case.
  - Apply a second coupon and confirm the first is replaced.
  - Change quantity/remove an item so a coupon stops qualifying; confirm it is removed and a toast appears.
  - Place a discounted order; confirm `orders.discount`, `razorpay_fee`, `total_before_fee`, `grand_total_fee_included` and the redemption row.
  - Accept the order, pay via Razorpay and via the webhook; confirm the redemption becomes `redeemed` once and event rows exist.
  - Cancel or reject an unpaid discounted order; confirm `released` and that the usage slot is freed.
  - Complete a manual refund; confirm `refunded` and that reports exclude it from redeemed stats.
  - Edit a pending discounted order below `minSubtotal`; confirm the coupon is released and totals recalculate.
  - Admin create/update/deactivate/delete; confirm `discount_audit_logs` and `audit_logs` rows.
  - Check the report numbers for a known redeemed order.

## 5. New and changed file index

| File                                                                 | Action     | Step |
| -------------------------------------------------------------------- | ---------- | ---- |
| `src/lib/Database/Migrations/*_discounts_table.sql`                  | New        | 1    |
| `src/lib/Database/Migrations/*_discount_redemptions_table.sql`       | New        | 1    |
| `src/lib/Database/Migrations/*_discount_redemption_events_table.sql` | New        | 1    |
| `src/lib/Database/Migrations/*_discount_audit_logs_table.sql`        | New        | 1    |
| `src/lib/Database/Migrations/*_cart_discount_id.sql`                 | New        | 1    |
| `src/lib/Database/Migrations/*_audit_logs_discount_actions.sql`      | New        | 1    |
| `src/lib/Database/Dump/LATEST_SCHEMA.sql`                            | Edit       | 1    |
| `src/utils/Discount/discount.constants.ts`                           | New        | 2    |
| `src/utils/zod/discount/discount.zod.ts`                             | New        | 2    |
| `src/types/Discount/discount.types.ts`                               | New        | 2    |
| `src/types/Cart.types.ts`                                            | Edit       | 2    |
| `src/types/Order/Order.types.ts`                                     | Edit       | 2    |
| `src/types/AuditLog/auditLog.types.ts`                               | Edit       | 2    |
| `src/services/Setting.service.ts`                                    | Edit       | 2    |
| `src/utils/Discount/money.util.ts`                                   | New        | 3    |
| `src/utils/Discount/conditionCheckers.util.ts`                       | New        | 3    |
| `src/utils/Discount/applyDiscount.util.ts`                           | New        | 3    |
| `src/utils/Order/orderInvoice.util.ts`                               | Edit       | 3    |
| `src/utils/Discount/discountValidation.util.ts`                      | New        | 4    |
| `src/utils/Discount/discountRedemption.util.ts`                      | New        | 5    |
| `src/app/api/user/orders/route.ts`                                   | Edit       | 5    |
| `src/utils/Payment/paymentState.util.ts`                             | Edit       | 5    |
| `src/app/api/user/orders/[orderId]/cancel/route.ts`                  | Edit       | 5    |
| `src/app/api/manager/orders/[orderId]/route.ts`                      | Edit       | 5    |
| `src/app/api/manager/orders/[orderId]/cancel-request/route.ts`       | Edit       | 5    |
| `src/app/api/manager/orders/[orderId]/items/[itemId]/route.ts`       | Edit       | 5    |
| `src/utils/Order/orderRecalculate.util.ts`                           | Edit       | 5    |
| `src/app/api/manager/cancellation-refunds/[orderId]/route.ts`        | Edit       | 5    |
| `src/app/api/user/cart/discount/route.ts`                            | New        | 6    |
| `src/utils/Cart/cart.util.ts`                                        | Edit       | 6    |
| `src/app/api/user/cart/route.ts`                                     | Edit       | 6    |
| `src/app/api/user/cart/items/route.ts`                               | Edit       | 6    |
| `src/app/api/user/cart/items/[variantId]/route.ts`                   | Edit       | 6    |
| `src/app/(components)/Pages/CartClient.tsx`                          | Edit       | 6    |
| `src/proxy.ts`                                                       | Edit       | 6    |
| `src/i18n/messages/en.json`, `src/i18n/messages/hi.json`             | Edit       | 6, 7 |
| `src/app/api/admin/discounts/route.ts`                               | New        | 7    |
| `src/app/api/admin/discounts/[discountId]/route.ts`                  | New        | 7    |
| `src/app/[locale]/admin/discounts/page.tsx`                          | Edit       | 7    |
| `src/app/(components)/Pages/Admin/AdminDiscountsClient.tsx`          | New        | 7    |
| `src/utils/Discount/discountReport.util.ts`                          | New        | 8    |
| `src/app/api/admin/discounts/reports/route.ts`                       | New        | 8    |
| `scripts/discount-check.mjs`                                         | New        | 9    |
| `package.json`                                                       | Edit       | 9    |
| `src/assets/docs/Project_Based/README_DISCOUNTS.md` and related docs | New / Edit | 10   |

## 6. Risks and edge cases to watch

- Legacy money boundary: every rupee `DECIMAL` read goes through `parseDecimalToPaise` (string input), never `Number(price) * 100` float math. Writes use `paiseToRupeesDecimal`.
- The fee base includes personalization extra charges in the existing order formula. `applyDiscount()` keeps `extraChargesPaise` in `totalBeforeFee` and never discounts it.
- TiDB locks: keep the reserve, capture and release transactions short. No external Razorpay call runs inside the redemption transaction.
- Abandoned open orders hold a `reserved` slot for as long as the order stays open. The reconciliation job is a follow-up; admins can see reserved counts later if needed.
- Admin edits/deactivation do not push to open carts. They apply at the next cart read, cart mutation or order placement, and the shopper sees a toast or a 409 with the updated cart.
- Payment capture must never fail because of a coupon ledger inconsistency. Log and ignore invalid transitions there.
- Refunded rows leave the redeemed-only report; the ledger keeps the history and the events table keeps the full path.
- Case-insensitive coupon codes: canonical uppercase in the app plus `utf8mb4_general_ci` on the column.
- Duplicate code create: catch `ER_DUP_ENTRY` and answer 400, never 500.
- Zero-payable orders: reject coupons that drop the grand total below 100 paise.

## 7. Open questions for the owner

Reply "use defaults" to accept every recommended decision in §2.

1. Money boundary (D1): confirm keeping existing order/product money columns in rupee `DECIMAL` while all discount logic, tables and reports use paise integers. Or do you want a separate project to move every existing money column to paise?

- I'd say that ki jaisa abhi orders + payments table me jaise money jaisa jo hora hai waisa hi tum order wala hi karo, properly . ye complicate mt karo decimal ko paise me convert krke itna chod bhangda. just dont overcomplicate it, see the existing payments and orders invoice thing how they are working cz they are working perfectly.

2. Reservation timing (D2, D3): confirm reserving at order placement and releasing only when an unpaid order closes. Or do you want release on every failed payment attempt (that needs a re-reserve step inside `POST /pay` before creating the Razorpay order)?

- tbh ye reservation ka koi scene samjh nhi aya, agar copuon apply kia aur woh apply hojayega fir us order ke liye, fir jab order place hojayega tab woh coupon ka entry hojayega ki woh reserve huwa hai, fir jab payment hojayega mtlb woh use hogaya toh Used status hojayega coupon me so admin dekh payega easily ki kaunsa user kaunsa coupon abhi use kr chuka hai. and jab payment hojayega tab count hoga ki woh coupon used huwa hai and agar us copuon me usage limit hoga toh payment ke baad hi woh count hoga limit. and pay now button pe click hone pe agar ayesa scene hoga ki koi coupon ka max limit use hogaya hai toh udar dik jayega coupon not available krke, so please remove the coupon fir woh click karega on the cross on the coupon fir woh coupon remove hojayega fir woh pay now pe click kr payega. aur pay now button pe click krne pe tabhi woh coupon usage check hoga agar us order me discount applied hoga warna it will normally work how it is working.

3. `newUserOnly` (D5): confirm the recommended "no live, paid or refunded order" definition. Or use "no paid or refunded order ever"?

- if no paid order exists for that user it means they have never ordered and ever. so in this case they will stay new user only.

4. Reporting (D14): confirm gross/net mean the discounted component amounts from the redemption ledger, not the whole order value. Or should the report also show total order value?

- why are you asking me this? In the invoice summary it already shows the Discount as 0 right now, we will just fucking put the discount amount into that if discount is being applied on the items sub total or in general, but if the coupon is affecting the fee or the delivery charges then we'll do the strike through the fee/delivery charges and then write Free if free otherwise we will write the - rs fee in the discount line so it would be seem that ohhh this much amount has been deducted from the fee/delivery. and i've already told you, that discount amount is applied on the 'total_before_fee' END OF THE DISCUSSION. DO NOT GET CCONFUSED.

5. Rollout toggle (D8): keep `backend:discount` default off, or ship without a toggle?

- Keep it default off

6. Seed data: should `SAVE10` and `FREESHIP599` be inserted by a migration/seed script, or created by you in the admin UI?

- No Seed

7. UI scope: this plan includes both the cart coupon UI and the admin discounts page. Confirm both are in scope, or API-only?

- ui scope is in the cart page, in the user orders page, in the manage orders page, and in the transaction pages
