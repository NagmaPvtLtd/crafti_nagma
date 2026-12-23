# 11 — `payment.failed` can reset a closed/rejected order back to `pending`

- **Priority:** Low
- **Area:** Payments state machine / order status consistency
- **Affected files:**
  - `src/utils/Payment/paymentState.util.ts` (`applyFailedPayment`, lines 199–313; order update guard at lines 262–267)
  - Callers: `src/app/api/public/webhooks/razorpay/route.ts` (lines 146–163), `src/app/api/user/orders/[orderId]/verify/route.ts` (lines 225–241)
  - Reference: `src/utils/Payment/paymentState.util.ts` `applyCapturedPayment` (ticket 02 adds order-status guard)
- **Related tickets:** `02-refunded-closed-order-capture-guard.md`, `03-cancellation-voids-active-payments.md`
- **Status:** Open — verified against code on 2026-12-23

## Code verification (2026-12-23)

- **Result: REAL.** `applyFailedPayment()` in `paymentState.util.ts` runs `UPDATE orders SET payment_status = 'pending' ... WHERE id = ? AND payment_status = 'failed'` with no `order_status` guard. A late `payment.failed` for a `cancelled`/`rejected` order whose `payment_status` is `failed` resets it to `pending`.
- Still to do: add the `order_status IN ('pending', 'accepted')` guard, keep the actual status in the return value, update docs.

## Summary

`applyFailedPayment()` marks the matched payment row failed, then tries to reset the order's `payment_status` from `failed` to `pending` so the shopper can retry:

```sql
UPDATE orders
   SET payment_status = 'pending', updated_at = ?
 WHERE id = ? AND payment_status = 'failed'
```

This update checks `payment_status` but **not** `order_status`. If an unpaid order was already closed (`order_status` `rejected` or `cancelled`) and happened to have `orders.payment_status = 'failed'` (for example after a previous failed attempt, or after cancellation cleanup), a late `payment.failed` webhook/verify for an old attempt resets its `payment_status` to `pending`. A closed order should never be reset to an open-looking pending payment state.

Although `/pay` still rejects non-`accepted` orders (`ORDER_NOT_PAYABLE`), inconsistent closed orders with `payment_status = 'pending'` can surface misleading state in shopper/manager/admin UIs and reports, and violate the state model where a closed order should stay closed/failed or refund-pending.

## Current behavior / root cause

### `applyFailedPayment` selects only payment/order payment status

Query lines 208–219:

```sql
SELECT p.id, p.order_id, o.order_number, o.user_id,
       p.amount, p.currency, p.status,
       o.payment_status AS order_payment_status
  FROM payments p
  JOIN orders o ON o.id = p.order_id
 WHERE p.gateway_order_id = ?
 ORDER BY p.created_at DESC, p.id DESC
 LIMIT 1
 FOR UPDATE
```

It does not select `o.order_status` (or `order_refunded`).

Guard lines 232–241 only prevents downgrade of a `captured`/`refunded` **payment row**:

```ts
if (row.status === "captured" || row.status === "refunded") {
  ... return handled: true, changed: false
}
```

Then lines 251–260 update the payment row to `failed`.

Then lines 262–267:

```ts
const [result] = await conn.query(
  `UPDATE orders
      SET payment_status = 'pending', updated_at = ?
    WHERE id = ? AND payment_status = 'failed'`,
  [now, row.order_id],
);
```

No `order_status IN ('pending','accepted')` guard (nor `order_status NOT IN ('cancelled','rejected')`). So any rejected/cancelled order with `payment_status = 'failed'` gets flipped to `pending`.

Return value line 301:

```ts
orderPaymentStatus: changed ? "pending" : row.order_payment_status,
```

reports pending to callers (webhook ignores, verify returns error anyway).

### How closed order can have `payment_status = 'failed'` before late failure event

- Shopper direct cancel (`user/orders/[orderId]/cancel/route.ts`) on pending unpaid order sets order `cancelled`, marks active `created`/`authorized` payments failed. Depending on order's prior `payment_status` (could be `failed` from earlier attempt, or after cancel-payment sets `pending → failed`), order may have `payment_status = 'failed'`.
- `cancel-payment` sets `pending → failed` when last active attempt cleared; if order later closed/rejected while `payment_status='failed'` (e.g. manager moves/rejects unpaid order), it remains failed.
- Manager rejection on an order whose previous attempt failed leaves `payment_status='failed'` unless ticket 03 changes something.
- Then a late `payment.failed` webhook for that old attempt (Razorpay retry/delayed delivery) calls `applyFailedPayment`, matches the old row, and runs the order update → `pending`.

### Reproduction

1. Create an accepted order; make a payment attempt that fails (or call `cancel-payment`), so `orders.payment_status = 'failed'` and `payments` has a `failed`/`created` row.
2. Close the order while unpaid: shopper cancels pending order (`order_status = 'cancelled'`) or manager sets `order_status = 'rejected'`. Ensure `orders.payment_status = 'failed'` (for shopper cancel of pending order whose payment status was failed; or manager rejection preserves failed).
3. Deliver a signed `payment.failed` webhook for that attempt's Razorpay order id (or hit verify that sees Razorpay payment failed for a created row on that order).
4. Actual: Webhook returns 200; `payments` row set `failed`; `orders.payment_status` changes `failed → pending` while `orders.order_status` remains `cancelled`/`rejected`.
5. Expected: order remains closed with `payment_status = 'failed'` (no change to `pending`); only payment row failure/reason/audit updated as appropriate.

## Expected behavior

1. **Order payment_status reset only for open/unpaid orders.**
   - The `UPDATE orders` in `applyFailedPayment` must include an order-status guard, e.g. `AND order_status IN ('pending', 'accepted')` (since unpaid orders can only be `pending`, `accepted`, or `rejected` per `README_MANAGER_ORDERS.md`; `cancelled` is shopper-cancelled). Alternatively `AND order_status NOT IN ('cancelled', 'rejected')`.
   - If order is `cancelled`/`rejected`, no order update; `changed` stays `false`, returned `orderPaymentStatus` stays the actual closed order's payment status (e.g. `failed`), not `"pending"`.
   - Do not modify closed order's `order_status`, `order_refunded`, `payment_lock_until` from `applyFailedPayment` (lock cleanup belongs to cancellation paths; this helper only updates payment_status on open orders).
2. **Payment row behavior remains sensible.**
   - Captured/refunded payment rows still never downgraded (existing guard).
   - For a late `payment.failed` on a still-`created`/`authorized` row of a closed order, marking the payment row failed is correct (attempt did fail); audit `PAYMENT_FAILED` can still be written when payment row changes.
   - If a captured payment row is protected, no order reset.
3. **`changed` and return semantics accurate.**
   - `changed` reflects whether the **order** payment_status changed (existing meaning used by callers; webhook doesn't use it, but keep semantics).
   - Return `orderPaymentStatus`: if order update not applied, report the actual current order payment status (row.order_payment_status), not pending.
4. **Select order status for clarity/guard consistency** (optional but recommended) and keep lock ordering consistent with other payment helpers (order row first, payment row second; coordinate with ticket 02/09 refactor).
5. **No regression for normal retry flow:**
   - Accepted/pending unpaid order with `payment_status = 'failed'` and failed attempt: new failure event still resets order payment_status to `pending` so shopper can retry (existing behavior).
   - Failed attempt on order with `payment_status = 'pending'`: order stays `pending`; `changed=false`; existing behavior preserved.
6. **Docs/JSDoc update** (`applyFailedPayment` description: only open orders reset to pending; closed orders keep payment status).

## Suggested implementation

### Minimal guard

```ts
const [result] = await conn.query(
  `UPDATE orders
      SET payment_status = 'pending', updated_at = ?
    WHERE id = ?
      AND payment_status = 'failed'
      AND order_status IN ('pending', 'accepted')`,
  [now, row.order_id],
);
```

- Add `o.order_status AS order_status` to the locked select (interface `PaymentOrderRow` extend with `order_status?: string` or specific type) if you want to log/branch; the SQL guard alone suffices for correctness.
- Return `orderPaymentStatus`: `changed ? "pending" : row.order_payment_status` works if `changed` false; no need to refetch. If order was `rejected` with `payment_status='failed'`, returns `"failed"` (actual).
- Note: `row.order_payment_status` is read before update and stays accurate when order update skipped. If order was updated by another transaction? We hold `FOR UPDATE` locks on joined rows; transaction serializes.

### Coordination with broader refactor (optional)

- Ticket 02/09 may change `applyCapturedPayment` to lock orders first; consider using same locking order in `applyFailedPayment` (explicit `SELECT ... FROM orders o JOIN payments p ...` or order-first query) to reduce deadlock risk with concurrent verify/cancel. At minimum ensure current join `FOR UPDATE` locks order row (it generally does) and don't introduce inconsistent lock order.
- Do not touch `applyCapturedPayment` in this ticket except if extracting shared helper; keep diff focused.

### Docs

- Update `applyFailedPayment` JSDoc line 198: "Marks a payment failed and keeps an unpaid open order payment_status pending for retry; closed (cancelled/rejected) orders keep their state."
- `README_RAZORPAY_WEBHOOKS.md` line 15–17 ("keep an unpaid order payment_status = 'pending'") → note "an unpaid, still-open order"; closed orders are not reopened.
- Route JSDoc step 7 if it claims pending unconditionally.

## Constraints

- Use `query()`, never `execute()`.
- Keep transactions short, no external API calls; existing helper pattern unchanged.
- Do not change webhook response semantics (valid event 200; DB failure 500).
- Preserve `applyFailedPayment` captured/refunded guard and audit behavior.
- Follow `README_MANAGER_ORDERS.md` unpaid status rules and `README_PAYMENTS.md`.

## Acceptance criteria

- [ ] Late `payment.failed` (webhook and verify callers) on a `rejected` or `cancelled` order with `payment_status = 'failed'` leaves `orders.payment_status = 'failed'` (does not become `pending`), `changed=false`, returns actual status `"failed"`.
- [ ] Same on closed order with `payment_status='pending'` (inconsistent seed) leaves it unchanged (where id + failed condition already prevents; no reopen).
- [ ] Payment row for the closed order's old attempt is still marked failed (if not captured/refunded) with reason/raw response/audit as before.
- [ ] Captured/refunded payment rows still untouched by late `payment.failed` (existing guard).
- [ ] Open `accepted` or `pending` order with `payment_status='failed'` still resets to `pending` on failure event (`changed=true`, return pending), allowing retry.
- [ ] Open `accepted` order with `payment_status='pending'` stays `pending` (`changed=false`), existing behavior.
- [ ] Concurrent failure event vs manager rejection/shopper cancel serializes: either rejection commits first and failure guard leaves closed state, or failure resets to pending and rejection then sets closed state; final state never closed+`pending` due solely to failure event after closure.
- [ ] Docs/JSDoc updated.

## Test plan

1. **Rejected order + failed payment:** seed `order_status='rejected'`, `payment_status='failed'`, payment row `created` with gateway order id. Call `applyFailedPayment` (via signed webhook and via verify mock). Assert payment row failed, order payment_status still `failed`, `changed=false`, response orderPaymentStatus `"failed"`, `PAYMENT_FAILED` audit written.
2. **Cancelled order + failed payment:** same with `order_status='cancelled'`. Assert stays cancelled+failed.
3. **Open accepted order regression:** seed accepted + payment_status `failed` + payment row created/failed; failure event → order payment_status `pending`, `changed=true` (if row didn't already... order update affected 1), return pending.
4. **Open accepted pending:** seed accepted + payment_status pending; failure event → order stays pending, changed=false.
5. **Captured guard regression:** captured row + paid order; late failure event → no changes to order/payment.
6. **Refunded guard regression:** refunded row + refunded order; late failure event → no changes.
7. **Concurrency:** run manager reject (ticket 03) alongside failure webhook for same order; assert final order status closed and payment_status not left pending (unless order itself accepted/pending, which it isn't).

## Out of scope

- Cancellation paths voiding active payments/clearing lock → ticket 03.
- Captured/refunded/closed order capture guards → ticket 02.
- Duplicate captures → ticket 09.

## Questions for admin

> Write your answer directly after each `Answer:` line. If left blank, the implementer should use the recommended option.

1. For closed unpaid orders (`rejected`/`cancelled`), should `applyFailedPayment` still mark an old `created`/`authorized` payment row as `failed` and write a `PAYMENT_FAILED` audit, or should it completely ignore the event? (Recommended: mark the payment row failed + audit because the attempt did fail, but never touch the closed order's payment_status; keeps attempt history accurate.)
   **Answer:**

2. Is `order_status IN ('pending', 'accepted')` the correct allowed set for resetting order payment_status to `pending`, or are there any other open unpaid statuses that should be included? (Per current docs unpaid orders can only be `pending`, `accepted`, `rejected`; `cancelled` is shopper-cancelled. Recommended: `pending`, `accepted` only.)
   **Answer:**

3. Should the returned `PaymentStateResult.orderPaymentStatus` for a blocked closed-order reset report the order's actual payment status (`failed`), or something else? (Recommended: actual status so callers/logs are truthful.)
   **Answer:**
