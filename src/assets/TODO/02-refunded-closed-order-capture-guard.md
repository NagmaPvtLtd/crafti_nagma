# 02 — Refunded or closed orders can be flipped back to paid

- **Priority:** High
- **Area:** Payments state machine / verify + webhook
- **Affected files:**
  - `src/utils/Payment/paymentState.util.ts` (`applyCapturedPayment`, lines 42–188; compare `applyFailedPayment` guard at 232–241)
  - `src/app/api/user/orders/[orderId]/verify/route.ts` (lines 167–218, 289–307)
  - `src/app/api/public/webhooks/razorpay/route.ts` (lines 107–143)
  - Reference: `src/app/api/manager/cancellation-refunds/[orderId]/route.ts` (manual refund completion sets refunded state)
  - Reference: `src/app/api/admin/payments/route.ts` (summary counts captured/refunded)
- **Related tickets:** `03-cancellation-voids-active-payments.md`, `09-duplicate-captured-payments.md`
- **Status:** Open — verified against code on 2026-12-23

## Code verification (2026-12-23)

- **Result: REAL (state guard missing).** `applyCapturedPayment()` in `src/utils/Payment/paymentState.util.ts` never reads `o.order_status` or `o.order_refunded` and never checks whether the matched payment row is already `refunded`. It always updates the payment to `captured` and the order to `paid`.
- `verify/route.ts` loads `order_status` but never rejects a `cancelled`/`rejected` order and never checks `refunded` before calling Razorpay or `applyCapturedPayment()`.
- The webhook route passes `payment.captured` / `order.paid` straight to `applyCapturedPayment()` with no order-state guard.
- Admin Q3 decision: only `accepted` (or already paid) orders may be paid. `POST /pay` already enforces `order.order_status === "accepted"` (`409 ORDER_NOT_PAYABLE`). `verify`, the webhook and `applyCapturedPayment` do not enforce this yet.
- Still to do: add the refunded/closed-order guard in `applyCapturedPayment` and the `accepted`/already-paid guard in `verify` and the webhook, then update docs.

## Summary

`applyCapturedPayment()` unconditionally sets:

```sql
payments.status = 'captured'
orders.payment_status = 'paid'
```

without checking the current payment/order state. `applyFailedPayment()` guards against downgrading a `captured`/`refunded` payment, but `applyCapturedPayment()` has no equivalent guard.

This allows:

1. A delayed or retried `payment.captured` / `order.paid` webhook after a manual refund to turn a **refunded** order back into **paid** and its payment back into **captured**.
2. A stale browser `verify` call on a refunded order (manual UPI refunds do not refund at Razorpay, so Razorpay still reports the payment as captured) to do the same.
3. A cancelled/rejected order to become paid if its checkout completes later. `verify` does not check that `orders.order_status` is still `accepted`, and its early idempotent return only fires when `payment.status === "captured" && order.payment_status === "paid"`.

When this happens, the manual refund state disappears from the admin payments summary (`GET /api/admin/payments` counts `captured` vs `refunded` rows and derives `netEarned`), and the order is shown as paid again.

## Current behavior / root cause

### `applyCapturedPayment` has no state guard

In `src/utils/Payment/paymentState.util.ts`:

- The select (lines 51–62) reads only `p.status`, `o.payment_status` and amount/currency; it does **not** read `o.order_status`, `o.order_refunded`, or a separate locked order row.
- Amount check (lines 78–93) and currency check (lines 95–106) only validate money.
- It updates the matched payment to `captured` (lines 115–135) even when its status was `refunded` (or when the order was `cancelled`/`rejected`/`refunded`).
- It updates `orders.payment_status = 'paid'` and clears the lock (lines 139–146) without checking `order_status` or `order_refunded`.
- `changed` is calculated from `order_payment_status !== "paid"` (line 137), so flipping a refunded order logs a `PAYMENT_CAPTURED` audit row (lines 150–170).

`applyFailedPayment()` already shows the pattern for guarding state at lines 232–241 (`if (row.status === "captured" || row.status === "refunded") return unchanged`).

### `verify` does not check order state

`src/app/api/user/orders/[orderId]/verify/route.ts`:

- Reads `order_status` and `payment_status` (lines 167–178) but never rejects when the order is cancelled/rejected or the payment/order is refunded.
- Early idempotent return only checks `payment.status === "captured" && order.payment_status === "paid"` (line 200). On a refunded order, `payments.status` is `refunded` and `orders.payment_status` is `refunded`, so it proceeds.
- Fetches the Razorpay payment (lines 221–223). Because refunds here are manual UPI refunds, Razorpay still returns `status: "captured"`.
- Calls `applyCapturedPayment` (lines 289–299), which resets both rows.
- Also, even on an accepted-then-cancelled order, if a stale verify arrives with a valid signature, it marks the closed order paid as long as the Razorpay payment is captured.

### Manual refund completion (reference)

`PATCH /api/manager/cancellation-refunds/[orderId]` sets `orders.payment_status = 'refunded'` and updates `payments.status = 'refunded' WHERE order_id = ? AND status = 'captured'` (lines 120–134). A delayed/retried capture webhook or stale verify afterwards overwrites that state.

### Reproduction scenarios

**A. Delayed webhook after refund**

1. Order paid (`payments.status = captured`, `orders.payment_status = paid`).
2. Manager approves cancellation with refund → order becomes `rejected`, `order_refunded = true`.
3. Manager completes manual UPI refund → `orders.payment_status = refunded`, `payments.status = refunded`.
4. A delayed/retried `payment.captured` or `order.paid` webhook arrives for that `gateway_order_id`.
5. Actual: `payments.status = captured`, `orders.payment_status = paid`; refund is lost from admin payments summary. Expected: no state change.

**B. Stale browser verify on refunded order**

1. Same refunded order as above.
2. Shopper has an old checkout/tab and calls `POST /api/user/orders/[orderId]/verify` with a previously valid signature / Razorpay payment id.
3. Actual: verify returns 200 paid, order/payment flip back to paid/captured. Expected: rejected/ignored without DB changes.

**C. Cancelled/rejected order with late checkout**

1. Order accepted, shopper starts Pay Now (Razorpay order created).
2. Manager approves cancellation (order becomes `rejected`) or shopper cancels a pending order (order becomes `cancelled`).
3. Shopper completes checkout; webhook `payment.captured` or browser verify arrives.
4. Actual: closed order becomes `paid`. Expected: order stays closed; late capture is not silently applied (see open question about real money captured at Razorpay).

## Expected behavior

1. **No write may revive a refunded payment/order.**
   - If the matched payment row is `refunded`, or `orders.payment_status === 'refunded'`, `applyCapturedPayment` must not change `payments.status`, `orders.payment_status`, `orders.payment_lock_until`, or paid fields, and must not write a `PAYMENT_CAPTURED` audit row.
   - Return a structured result so callers can distinguish "ignored because already refunded/closed" from "captured successfully".

2. **No write may mark an unpaid closed order as paid.**
   - If `orders.order_status` is `cancelled` or `rejected` and the order is not already paid, `applyCapturedPayment` must not set `payments.status = 'captured'` or `orders.payment_status = 'paid'`. (Manual UPI refunds currently keep paid order rows; do not disturb a legitimately paid order that is waiting for refund — `order_refunded = true` + `payment_status = paid`.)
   - Log an explicit warning with order id/number, source (`verify`/`webhook`), gateway order id, gateway payment id, and current order/payment statuses.
   - What to do with money genuinely captured at Razorpay on a closed order is an admin decision (see questions); it must never silently flip the order to paid.

3. **Legitimate idempotency is preserved.**
   - A normal already-captured payment + already-paid order (even if order status has moved on to `crafting_in_progress`, `slight_delay`, `almost_done`, `shipped`, or `delivered`) must remain idempotent: duplicate webhooks/verify return the current paid state without downgrade, and verify's early return may still queue/ensure the invoice job once (see ticket 12).
   - An order that is already `paid` and then `rejected` with `order_refunded = true` (refund pending, payment still `captured`) must not be flipped to `refunded` or otherwise corrupted by a late capture event.

4. **`verify` checks order state before doing Razorpay work.**
   - Before fetching/capturing at Razorpay, reject with a clear `409` (e.g. `ORDER_NOT_PAYABLE` / `PAYMENT_REFUNDED` / `ORDER_CLOSED` — exact code to confirm) when:
     - order/payment is refunded, or
     - order is `cancelled`/`rejected` and not already paid, or
     - the order is otherwise not in a payable state (at minimum not `accepted` when unpaid; see question about `pending`).
   - The early idempotent return remains for genuinely paid+captured orders, but must not short-circuit to `paymentStatus: "paid"` for a refunded order.
   - Do not call Razorpay capture for a closed/refunded order.

5. **Webhook stays retry-friendly.**
   - For a valid signature event that is deliberately ignored because the order is refunded/closed, return `200 { ok: true }` (so Razorpay does not retry forever) and log it. Do not return `500` for a business-state ignore.
   - Do not queue an invoice job when the event was ignored/blocked.
   - Keep the existing amount/currency validation and idempotent behavior.

## Suggested implementation

- Extend the locked select in `applyCapturedPayment()` to fetch `o.order_status`, `o.order_refunded`, and (already fetched) `o.payment_status`. Ensure the order row is locked before deciding (see ticket 09 for serializing duplicate captures; keep lock ordering consistent with other routes: order row first, then payment).
- Add a guard block before any UPDATE:
  - `row.status === "refunded" || row.order_payment_status === "refunded"` → rollback, return `{ handled: true, changed: false, ignored: true, reason: "refunded", orderId, orderPaymentStatus: "refunded" }` (or similar extended `PaymentStateResult` shape).
  - `order_status === "cancelled" || order_status === "rejected"`:
    - If `order_payment_status === "paid"` (already paid, e.g. refund pending): do not change order state; return unchanged/idempotent with `orderPaymentStatus: "paid"`.
    - Otherwise: do not update payments/orders; rollback and return ignored/blocked with current statuses and log warning. Decide with admin whether to separately record the captured money for refund handling.
  - For unpaid `pending`/other non-accepted statuses: see question.
- Add unit-like checks in `verify/route.ts` after loading order/payment and before the early idempotent return/Razorpay fetch:
  - Normalize current order/payment state; if refunded/closed → return `409` with the agreed code/message.
  - Keep `payment.status === "captured" && order.payment_status === "paid"` early return only when not refunded; queue invoice and run worker as today.
- Optionally extract a shared guard helper (e.g. `isOrderClosed` / `isRefunded`) so verify, webhook, cancellation routes, and apply helpers agree on state definitions.
- Update JSDoc workflow comments in both routes and `README_PAYMENTS.md` / `README_RAZORPAY_WEBHOOKS.md` if response/behavior changes.
- Audit behavior: `PAYMENT_CAPTURED` audit only when transition actually happens; blocked attempts should log server-side (and optionally a dedicated audit action if admin approves a schema/enum change — audit action enum is in `LATEST_SCHEMA.sql` lines 553–575; TiDB migration rules apply).

## Acceptance criteria

- [ ] Refunded order (`orders.payment_status = 'refunded'`, `payments.status = 'refunded'`, `order_status` rejected/cancelled): signed `payment.captured` and `order.paid` webhooks do **not** change `payments.status`, `orders.payment_status`, `order_refunded`, or audit rows; webhook returns 200; no invoice job queued.
- [ ] Same refunded order: stale `POST /verify` with valid signature returns a 4xx state error (agreed code), makes no Razorpay capture call, and changes no DB rows.
- [ ] Cancelled or rejected unpaid order with a late captured payment: webhook and verify do not set the order to paid; state remains closed; warning logged; no invoice job.
- [ ] Cancelled/rejected order with `payment_status = 'paid'` and `order_refunded = true` (refund pending): late capture events do not change its state.
- [ ] Normal accepted unpaid order still becomes paid through verify and/or webhook, exactly as before; invoice job queued once (with ticket 12).
- [ ] Already-paid order that later moves to `crafting_in_progress`/`shipped`/`delivered`: duplicate capture webhook/verify remains idempotent and does not downgrade or error.
- [ ] Existing `applyFailedPayment` behavior remains intact; guard doesn't regress capture verification.
- [ ] JSDoc and relevant docs are updated.

## Test plan

1. Create a paid order with captured payment; run manager refund flow (`PATCH /api/manager/cancellation-refunds/[orderId]`) until DB shows `order_status = rejected`, `order_refunded = true`, `payment_status = refunded`, `payments.status = refunded`.
2. Send signed `payment.captured` and `order.paid` webhooks (Razorpay test payload using the original `gateway_order_id`/`gateway_payment_id`) → assert 200, DB unchanged, no new `PAYMENT_CAPTURED` audit, no new invoice job, admin payments summary still shows refunded/net earned correct.
3. Call verify on the refunded order with valid body/signature → assert 409 (agreed code), DB unchanged, Razorpay capture API not called.
4. Create accepted order + payment row `created`; set `orders.order_status = 'rejected'` (simulate manager cancellation); send captured webhook and verify → assert order not paid, payment not captured, no invoice job, warning log.
5. Regression: accepted order normal capture via webhook and verify → paid; repeat webhook → idempotent, no extra audit; move order to `crafting_in_progress`/`shipped` and repeat webhook → still idempotent.
6. Edge: paid + rejected + `order_refunded = true` with payment still `captured`; send captured webhook/verify → assert payment_status/order_refunded unchanged and no false refunded/paid flip.

## Constraints

- Follow `src/assets/docs/Project_Based/README_PAYMENTS.md`, `README_RAZORPAY_WEBHOOKS.md`, `README_MANAGER_ORDERS.md`, and `README_KEEP_IN_MIND_TIDB_DB.md`.
- Use `query()`, never `execute()`. Keep transactions short; no external API calls inside DB transactions.
- Webhook ordering/duplicate deliveries are expected; helper must stay idempotent and safe under concurrent verify + webhook.
- Lock order: prefer locking the `orders` row first, then `payments`, matching cancel/cancel-payment routes to reduce deadlock risk.

## Questions for admin

> Write your answer directly after each `Answer:` line. If left blank, the implementer should use the recommended option.

1. What exact response should `POST /verify` give for a refunded/closed order? (Recommended: `409` with code e.g. `ORDER_NOT_PAYABLE` or `PAYMENT_REFUNDED`; please specify if frontend needs a particular code/message.)
   **Answer:** Are you really fucking stupid or something? The post verify is something when the user is paying and that payment is being verified. The cancellation refund thing is a different thing. When the user has paid for the order and they want to cancel their order after the payment is done, the timeline is very vast in the spectrum. So it won't matter that what Verify is doing, it will be able to manually do shit. It won't do any shit. The user has to, after the payment is done, the user has to request for the cancellation and when the manager will accept the cancellation, then only that cancellation request will be generated. Otherwise, it will not get generated. So after that, a lot of time has been passed so it does not matter the ma there is no way for the user to flip data or trigger the verify thing again. Are you fucking stupid?

2. If Razorpay genuinely captured money for a closed (cancelled/rejected) order — e.g. payment completed during the cancellation race — should the system:
   - (a) ignore the capture completely and rely on manual Razorpay dashboard refund (recommended: never flip order to paid; log for admin), or
   - (b) record the payment as captured for reconciliation and mark the order for manual refund (`order_refunded = true`) without setting order paid, or
   - (c) another flow?
     **Answer:** This question is also fucking stupid. You do not know what is going on. Read the question one answer and you will know.

3. Should an unpaid order in `pending` status (e.g. manager moved an accepted order back to `pending`) accept a completed payment, or only `accepted`? (Recommended: only `accepted` unless already paid; confirm.)
   **Answer:** Update this so that the payment create the pay API is only run when the order is accepted. If the order is not accepted then the user cannot pay for that order when the order status is in accepted state status. Then only the user can pay. So implement this in any API for a guard or something.
