# 03 — Cancelling an order must void in-flight payments

- **Priority:** High
- **Area:** Order cancellation / payment lifecycle
- **Affected files:**
  - `src/app/api/manager/orders/[orderId]/cancel-request/route.ts` (approval `cancelOrder()` at lines 341–357; reads before transaction at lines 148–219)
  - `src/app/api/user/orders/[orderId]/cancel/route.ts` (direct cancel transaction lines 272–373; guarded update lines 279–289; payment voiding lines 343–352)
  - `src/app/api/manager/orders/[orderId]/route.ts` (manager direct status PATCH to `rejected` around lines 278–284 — related close path)
  - Related: `src/utils/Payment/paymentState.util.ts` (`applyCapturedPayment` guard in ticket 02)
- **Related tickets:** `02-refunded-closed-order-capture-guard.md`, `04-razorpay-order-creation-outside-transaction.md`, `09-duplicate-captured-payments.md`
- **Status:** Open — verified against code on 2026-12-23

## Code verification (2026-12-23)

- **Result: REAL.** Manager approval in `src/app/api/manager/orders/[orderId]/cancel-request/route.ts` (`cancelOrder()`) sets `order_status = 'rejected'` and clears `payment_lock_until` but does not mark active `created`/`authorized` payment rows `failed`. The manager direct PATCH in `src/app/api/manager/orders/[orderId]/route.ts` also sets `rejected` without clearing the lock or failing active payment rows.
- The shopper direct-cancel route already marks active payment rows `failed` (`src/app/api/user/orders/[orderId]/cancel/route.ts`), as this ticket says.
- Admin Q1 decision (cancel must be blocked while a payment lock is active) is not implemented: no cancel route checks `orders.payment_lock_until` or an active payment row. Admin Q2 (a paid order cannot move back to `pending`) is already enforced by `orderStatusRules.util.ts` (`PAID_ORDER_CANNOT_BE_PENDING`).
- Still to do: void active payments on every close path, block cancellation while a payment is in progress, lock/read inside the transaction safely, and update docs.

## Summary

A payment started while an order is `accepted` can complete after the order has been cancelled/rejected:

- `PATCH /api/manager/orders/[orderId]/cancel-request` with `decision: "approved"` closes the order as `rejected` and clears `orders.payment_lock_until`, but it does **not** mark the order's active `created`/`authorized` `payments` rows as `failed`, unlike the shopper direct-cancel route.
- The shopper direct-cancel route does mark active payment rows failed, but the order can be cancelled while Checkout is still open (it only requires `order_status = 'pending'` and `payment_status <> 'paid'`), and `verify` has no order-status check. A completed payment then overwrites the cancelled order back to paid.
- `PATCH /api/manager/orders/[orderId]` can also move an unpaid order to `rejected` without clearing the lock or failing active payment rows.

Once ticket 02's state guard exists, late captures will not flip a closed order to paid — but cancellation still needs to invalidate/void in-flight payment attempts and decide what happens to money actually captured at Razorpay during the race.

## Current behavior / root cause

### 1. Manager cancel-request approval leaves payment rows alive

In `src/app/api/manager/orders/[orderId]/cancel-request/route.ts`:

- The order is read on `conn` but **outside** any transaction with a plain `SELECT` (lines 148–155). Checks for finished/paid/requestable happen before `beginTransaction()` (line 219).
- The pending request is read before the transaction (lines 201–217).
- The update of the request (lines 225–230) does not verify `affectedRows`, so two decisions racing could both proceed.
- `cancelOrder()` (lines 341–357) runs:

```sql
UPDATE orders
   SET order_status = 'rejected',
       cancelled_at = ?,
       order_refunded = ?,
       payment_lock_until = NULL,
       updated_at = ?
 WHERE id = ?
```

There is no equivalent of the shopper cancel route's payment update (shopper route lines 343–352):

```sql
UPDATE payments
   SET status = 'failed', failure_reason = '...', updated_at = ?
 WHERE order_id = ? AND gateway = 'razorpay' AND status IN ('created', 'authorized')
```

- Race with `pay/route.ts`: `pay` locks the order row `FOR UPDATE`, creates a Razorpay order, inserts a `payments` row, commits. Approval can then update the order to `rejected`, clear the lock, and leave the `created` payment row. Checkout later completes, `verify` / webhook marks rejected order paid.
- Because reads are outside the transaction, approval checks can also be stale relative to concurrent pay/verify/cancel operations.

### 2. Shopper direct cancel race

`src/app/api/user/orders/[orderId]/cancel/route.ts`:

- Direct cancel is allowed for `order_status = 'pending' AND payment_status <> 'paid'` (lines 279–289).
- It marks active `created`/`authorized` payments failed (lines 343–352), and clears the lock.
- But if Checkout is still open at Razorpay (possible e.g. manager moved accepted order back to pending while checkout is live, or stale checkout), the shopper can complete payment after the DB marked the payment row failed/order cancelled.
- `verify/route.ts` does not check `orders.order_status`; `applyCapturedPayment` (before ticket 02) updates any matched payment row to captured and the order to paid.
- Even with ticket 02 rejecting late capture, captured money needs a defined reconciliation path.

### 3. Manager direct status PATCH also closes without voiding payments

`src/app/api/manager/orders/[orderId]/route.ts` lines 278–284 sets `order_status` directly; when `nextStatus === 'rejected'` it does not clear `payment_lock_until` or fail active payment rows. It does close open cancel requests as approved (lines 295–301).

### Reproduction A — manager approves cancellation during checkout

1. Shopper has an `accepted`, unpaid order. Clicks **Pay Now**; `POST /pay` creates Razorpay order and `payments` row `created`, sets 5-minute lock.
2. Shopper had requested cancellation earlier (or request exists); manager approves with `refund: false`.
3. Order becomes `rejected`; `payment_lock_until` is cleared; the `payments` row remains `created`.
4. Shopper completes the still-open Checkout.
5. Webhook `payment.captured` and/or browser verify arrives.
6. Actual: rejected order becomes `payment_status = paid` (ticket 02). Expected: order stays rejected, payment attempt is failed/voided, late capture is not applied as payment.

### Reproduction B — shopper cancels pending order with checkout open

1. Order is `accepted`; shopper starts Pay Now (payment row `created`, lock set).
2. Order is moved back to `pending` (manager editable while unpaid) while checkout remains open.
3. Shopper clicks **Cancel order**; route allows because pending + payment_status <> paid; sets order `cancelled`, lock null, payment row `failed`.
4. Shopper completes Checkout; verify/webhook arrives with valid captured payment.
5. Actual: payment row `failed` → `captured`, cancelled order → `paid`. Expected: order stays cancelled; late capture is not applied.

## Expected behavior

1. **Every order-closing path atomically voids active payment attempts.**
   - In the same transaction that sets `order_status` to `cancelled` or `rejected`:
     - lock the order row with `SELECT ... FOR UPDATE` (or perform the state change with the row lock held),
     - re-read and re-validate current order status, payment status, refund flag, and pending cancellation request inside the transaction,
     - clear `payment_lock_until`,
     - update all `payments` rows for this order where `gateway = 'razorpay'` and `status IN ('created', 'authorized')` to `status = 'failed'` with a clear `failure_reason` (e.g. "Order cancelled" / "Order cancellation approved" — confirm wording) and `updated_at`,
     - never touch `captured`/`refunded` rows (paid orders awaiting refund must keep their captured payment),
     - ensure the cancel request update (`WHERE id = ? AND status = 'pending'`) actually affected a row; otherwise roll back and return conflict.
   - Cover:
     - manager cancel-request approval (`cancel-request/route.ts`),
     - shopper direct cancel (`user/orders/[orderId]/cancel/route.ts` — already does payment update; keep/verify lock ordering),
     - manager direct status PATCH to `rejected` (`manager/orders/[orderId]/route.ts`) — extract a shared helper if useful so close paths cannot drift.
   - Audit metadata should include how many payment rows were failed (optional but useful).
   - Reads used for authorization/validation in `cancel-request` should happen inside the transaction after locking the order row, or be re-checked after locking, to avoid stale-decision races.

2. **Ticket 02 guard must be in place or implemented together.**
   - `applyCapturedPayment` / `verify` must refuse to mark a cancelled/rejected order paid (unless already paid with refund pending).
   - This ticket alone (voiding rows) is not sufficient if delayed verify/webhook can still overwrite state.

3. **Define behavior for real captures that happen during the race.**
   - If Razorpay captured a payment before cancellation committed (DB still had `created`), disabling the local payment row must not silently lose the money from records. The pair of tickets must log it clearly and follow admin's chosen reconciliation/refund flow (see questions and ticket 02).
   - Do not auto-mark order paid after it is closed.

4. **No regression for paid-order cancellation + refund flow.**
   - Approving cancellation on a `paid` order with `refund: true` still requires `payment_status = 'paid'`, sets `order_status = 'rejected'`, `order_refunded = true`, clears lock, and leaves captured payment row intact for the manual refund page.
   - Approving cancellation on an unpaid order with `refund: true` still returns `409 ORDER_NOT_PAID`.

## Suggested implementation

- Add a shared helper (e.g. in `src/utils/Payment/paymentState.util.ts` or a new order-cancel util) that, given a `PoolConnection`, `orderId`, timestamp and reason, runs:

```sql
UPDATE payments
   SET status = 'failed',
       failure_reason = ?,
       updated_at = ?
 WHERE order_id = ?
   AND gateway = 'razorpay'
   AND status IN ('created', 'authorized')
```

and return `affectedRows` so callers can include it in audit/logs.

- In `cancel-request/route.ts`:
  - Begin the transaction earlier (or take a fresh connection and `beginTransaction`), then `SELECT ... FROM orders WHERE id = ? FOR UPDATE`.
  - Perform the existing "finished / not paid / not requestable" checks against the locked row.
  - Read the newest pending `order_cancel_requests` row inside the transaction (optionally `FOR UPDATE`), update with `affectedRows` check.
  - On approval, update order + void active payments in the same transaction, commit.
  - Update JSDoc workflow/step list accordingly.
- In `user/orders/[orderId]/cancel/route.ts`:
  - Keep `payments` failure update; verify it runs in same transaction and under order row lock (currently order update itself acts as guard but does not `SELECT ... FOR UPDATE` explicitly; consider locking order row first for consistency with pay/verify/cancel-payment).
  - Confirm reason/wording consistent with shared helper.
- In `manager/orders/[orderId]/route.ts`:
  - When `nextStatus === 'rejected'`, clear `payment_lock_until` and fail active payments (prefer transaction + locked order read). Also ensure guard rules still apply.
- Coordinate with ticket 02 for blocked late captures and ticket 09 for duplicate captures.
- Update docs: `README_MANAGER_ORDERS.md`, `README_PAYMENTS.md`, route JSDoc.

## Acceptance criteria

- [ ] Approving a cancel request on an `accepted` unpaid order with an active `payments` row (`created`/`authorized`) and lock:
  - order becomes `rejected`, `cancelled_at` set, `payment_lock_until = NULL`;
  - active payment row becomes `failed` with reason and `updated_at`;
  - cancel request becomes `approved`;
  - audit/notification still written (audit failure swallowed as before).
- [ ] Same flow on a `paid` order with `refund: true`: order becomes `rejected`, `order_refunded = true`, lock cleared, `captured` payment row stays `captured` (not failed), refund flow still works later.
- [ ] Shopper direct cancel on pending order still fails active `created`/`authorized` rows and clears lock; race with checkout cannot mark cancelled order paid after ticket 02.
- [ ] Manager direct PATCH to `rejected` clears lock and fails active payment rows too.
- [ ] Concurrent pay vs cancel-request approval serializes on the order row: either pay sees the order closed (`409 ORDER_NOT_PAYABLE`) before creating a Razorpay order, or cancel sees the resulting paid/payable state and handles conflict; no rejected order silently pays via verify/webhook.
- [ ] Cancel request update cannot be applied twice/stale (`affectedRows` checked; second decision gets 409/no pending request).
- [ ] Late `payment.captured` / `verify` on closed order leaves order closed (per ticket 02), logs, no invoice job.
- [ ] JSDoc and docs updated.

## Test plan

1. **Manager approve with active payment row:** seed accepted order + `payments` row `created` + `payment_lock_until` future + pending cancel request. PATCH approve `refund:false`. Assert order rejected, lock null, payment failed, request approved.
2. **Manager approve paid order:** seed paid order + captured payment + pending request; approve `refund:true`; assert payment still captured, order_refunded true; then complete refund via `/api/manager/cancellation-refunds/[orderId]` and assert statuses `refunded`/`refunded`.
3. **Manager approve unpaid refund true:** still `409 ORDER_NOT_PAID`.
4. **Shopper cancel with active payment:** manager moves accepted order to pending; seed active created payment; shopper POST cancel; assert cancelled, lock null, payment failed.
5. **Late capture after cancel:** with ticket 02 applied, simulate captured webhook and verify after cancellation; assert order remains rejected/cancelled, no order paid, warning logged, no invoice job.
6. **Manager direct PATCH rejected:** seed accepted order + created payment + lock; PATCH `{ orderStatus: "rejected" }`; assert lock cleared and payment failed.
7. **Concurrency:** run pay + cancel-request approval concurrently (in test script/mocked delays); verify final states are consistent and no order is both rejected and paid.

## Constraints

- Follow `src/assets/docs/Project_Based/README_PAYMENTS.md`, `README_MANAGER_ORDERS.md`, and `README_KEEP_IN_MIND_TIDB_DB.md`.
- Use `query()`, never `execute()`. Keep transactions short; no external network call inside them.
- Lock order should be consistent across routes (order row first, then payment rows) to reduce TiDB deadlocks.
- Preserve existing response shapes unless extending metadata; keep Next.js 16 async params handling.

## Questions for admin

> Write your answer directly after each `Answer:` line. If left blank, the implementer should use the recommended option.

1. Should cancellation be **blocked** while a payment is locked/in-flight, or always allowed while voiding the active payment attempt? (Recommended: allow cancellation, void active rows, and refuse late capture per ticket 02; blocking risks trapping shoppers when a checkout tab died.)
   **Answer:** If the status is in accepted status mode and the user tries to click on the pay button and a Razor P checkout opens. So the order table kind of locks that the payment is active for this order. So, update any API which you feel like. So, for example, the cancel API, which in this case it will delete, it will cancel their own order, won't get triggered and it will show a message that payment is pending for this order. Please try to cancel after. X minutes.

2. Should manager moving an unpaid order from `accepted` back to `pending` also void any active payment attempt / clear lock? (Currently allowed by status rules; it creates the “pending order with open checkout” scenario.) Recommended: void active payment rows and clear lock when leaving `accepted` for `pending` too, or block that transition while payment lock is active — please decide.
   **Answer:** If the user has paid for the order and order status was accepted, then manager is also will not able to change the status to pending because the payment exists and payment has been made.
