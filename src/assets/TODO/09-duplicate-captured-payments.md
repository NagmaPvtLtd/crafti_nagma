# 09 — Second captured payment for an already-paid order is applied silently

- **Priority:** Medium
- **Area:** Payments state machine / duplicate captures / reconciliation
- **Affected files:**
  - `src/utils/Payment/paymentState.util.ts` (`applyCapturedPayment`, lines 42–188)
  - `src/app/api/user/orders/[orderId]/verify/route.ts` (lines 180–200, 289–307)
  - `src/app/api/public/webhooks/razorpay/route.ts` (lines 108–143)
  - Reference/accounting: `src/app/api/admin/payments/route.ts` (summary counts `captured` + `refunded`; list shows all payment rows)
  - Schema: `src/lib/Database/Dump/LATEST_SCHEMA.sql` (`payments` lines ~523+; no unique index on `gateway_order_id` / `gateway_payment_id`)
- **Related tickets:** `02-refunded-closed-order-capture-guard.md`, `03-cancellation-voids-active-payments.md`, `04-razorpay-order-creation-outside-transaction.md`, `08-payment-lock-shorter-than-checkout.md`, `12-duplicate-invoice-jobs-race.md`
- **Status:** Open — verified against code on 2026-12-23

## Code verification (2026-12-23)

- **Result: REAL.** `applyCapturedPayment()` locks only the payment row matching `gateway_order_id` and the joined order row; it never checks for another `captured`/`refunded` payment row on the same order. A second captured payment for a different `gateway_order_id` is updated to `captured` and the order is set to `paid` again with `changed = false`, no warning, no duplicate result. Callers cannot distinguish it from a normal idempotent retry.
- Still to do: detect sibling captured/refunded rows, return a duplicate flag/result, log structured details, avoid a second invoice, and answer the policy questions.

## Summary

One order can accumulate multiple Razorpay payment attempts (`payments` rows with different `gateway_order_id`s). If two different attempts both complete and are captured at Razorpay (possible via lock boundary/overlap in ticket 08, cancel/reopen races, or a late capture on a failed row), `applyCapturedPayment` processes each independently:

- For the **first** capture: matched row becomes `captured`, order becomes `paid`, audit written, invoice queued.
- For the **second** capture (different `gateway_order_id` / `gateway_payment_id`): its row is also updated to `captured`, the order is updated to `paid` again (no-op), `changed` is `false` because order was already `paid`, no audit is written, no warning/alert is raised, verify returns `200 paymentStatus: "paid"`, webhook returns `200`, and no second invoice is queued.
- Result: shopper was charged twice, but the system treats the second capture as an ordinary idempotent success. There is no flag, no `DUPLICATE` audit, no admin alert, and the admin payments summary (`capturedAmount` sums every `captured`/`refunded` payment row) counts both amounts as revenue — net earned is inflated until someone notices and manually refunds through Razorpay dashboard / cancellation flow (which is designed for cancelled orders, not duplicate captures on an active order).

The existing idempotency check only handles the **same** payment (same `gateway_order_id` / `gateway_payment_id`) being delivered again; it does not detect a **different** captured payment for the same order.

## Current behavior / root cause

### Matching is by one gateway order id and ignores sibling payment rows

`applyCapturedPayment` query (lines 51–62):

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

- It locks only the payment row matching `input.gatewayOrderId` (and joined order row); it does not look at other payment rows for the same order.
- When a second capture arrives for a different `gateway_order_id`, it matches a different row, sees its status (e.g. `created` or `failed`), amount/currency match, and proceeds.
- Both captures may serialize on the order row, but after the first commits, the second sees `order_payment_status = 'paid'` and still updates its own payment row to `captured` and executes `UPDATE orders SET payment_status = 'paid'`.
- `changed = row.order_payment_status !== "paid"` is `false` for the second, so it skips the `PAYMENT_CAPTURED` audit (lines 150–170). There is no duplicate-specific result, log, or metadata.
- Return value `{ handled: true, changed: false, orderId, orderPaymentStatus: "paid" }` is identical to a normal idempotent webhook retry, so callers cannot distinguish "same payment redelivered" from "a second real payment was captured".

### No DB-level uniqueness on gateway identifiers

`payments` schema has primary key `id` only; `gateway_order_id` and `gateway_payment_id` are plain columns with no unique constraint. While duplicate local rows for the same `gateway_order_id` are not the main cause (each attempt creates a new row with a new Razorpay order id), unique constraints would add defense against applying one Razorpay payment/order to multiple local rows.

### Verify and webhook callers treat `orderPaymentStatus === "paid"` as success

`verify/route.ts`:

- Early idempotent return only when `payment.status === "captured" && order.payment_status === "paid"` (lines 200–218). For the second attempt, its row status is `created`/`failed`, so it proceeds to fetch/capture at Razorpay, then calls `applyCapturedPayment`, gets `handled: true` and `orderPaymentStatus: "paid"`, and returns 200 success (lines 289–330).
- Shopper sees success toast even though charged twice.

`webhooks/razorpay/route.ts`:

- For second capture, `applyCapturedPayment` returns paid, so it calls `queueOrderInvoiceJob` (likely returns `invoice_exists`/`job_exists`), returns 200 with no warning because `result.handled` is true.

### Accounting impact

`GET /api/admin/payments` summary (documented in `README_PAYMENTS.md` lines 151–158):

- `capturedAmount` sums `payments.amount` for `status IN ('captured','refunded')`.
- With two captured rows for one order, both amounts are counted as captured revenue; `netEarned` includes the duplicate amount until/unless manually handled. Refund flow (`PATCH /api/manager/cancellation-refunds/[orderId]`) marks all captured rows for an order `refunded` and assumes one payment per paid order, not a partial duplicate refund.

### Reproduction scenarios

**A. Overlap from ticket 08/04**

1. Attempt A creates Razorpay order A and payment row A (`created`).
2. Lock expires/clears while Checkout A is still open; attempt B creates Razorpay order B and payment row B (A is marked failed or remains created), Checkout B opens.
3. Shopper completes Checkout A (capture webhook A / verify A arrives first): row A → `captured`, order → `paid`, invoice queued.
4. Shopper completes Checkout B (capture webhook B / verify B): row B → `captured`, order stays `paid`, no duplicate alert/audit, verify B returns 200 paid.
5. Actual: two captured payments, shopper charged twice, admin summary counts both; expected: duplicate detected/handled with explicit reconciliation path.

**B. Late capture on old failed row**

1. Attempt A times out; shopper starts attempt B; `pay` marks A `failed`, B `created`.
2. Checkout A was still open and completes; webhook A matches row A (`failed`) and flips it to `captured`, order paid.
3. Checkout B completes; webhook B matches row B and also marks captured. Same silent duplicate result.

**C. Two concurrent captures**

1. Two valid capture notifications (webhooks or verify) for different `gateway_order_id`s arrive close together for the same accepted order.
2. Both pass amount/currency checks; transactions serialize on order row; both end as `captured` rows with only one paid transition and no duplicate detection.

## Expected behavior

### Core requirements

1. **A second separate captured payment for an already-paid order must be detected explicitly.**
   - Under a lock on the order row (and the matched payment row), check:
     - Is this matched payment already `captured` (or `refunded`) and the order already paid/refunded by it? → normal idempotent repeat (same payment); return unchanged, no duplicate flag.
     - Does the order already have a **different** payment row that is `captured`/`refunded`, or is `orders.payment_status === 'paid'` from another captured payment? → **duplicate/excess capture**.
   - Ticket 02's refunded/closed guards still take priority: a refunded order must never be changed back to paid; a closed order must not flip to paid.
2. **Do not silently treat duplicate capture as normal success.**
   - Preserve the first captured payment and paid order state; do not overwrite the original payment row.
   - Record the second capture truthfully for reconciliation/audit (so money taken at Razorpay is traceable), log a structured critical warning with `orderId`, `orderNumber`, both local payment ids, both gateway order ids/payment ids, amounts, and source (`verify`/`webhook`), and return a result that callers can distinguish (e.g. extend `PaymentStateResult` with `duplicate?: boolean`, `existingPaymentId?: string`).
   - **Do not queue a second invoice job** for the duplicate capture; invoice exists once per order (ticket 12 handles race; webhook/verify callers check duplicate result before queueing).
   - Decide persistence semantics for the duplicate payment row with admin (see Questions): it must not erase evidence that Razorpay captured a second payment, and admin payments/refund tooling should surface it (at minimum visible as a `captured` row + warning/audit, or a dedicated reconciliation state).
   - Update audit behavior: currently second capture writes no audit because order already paid; add a `PAYMENT_DUPLICATE_CAPTURED` log/audit (if audit enum change allowed — coordinate with admin; otherwise structured `console.error` + metadata on duplicate result and admin UI visibility). Note: `audit_logs.action` enum needs migration if a new action is required (`LATEST_SCHEMA.sql` enum around lines 553–575; follow TiDB migration rules `README_MIGRATIONS.md`); if admin wants no schema change, use `console.error` + return flags and maybe reuse `PAYMENT_CAPTURED` with metadata? Do not write a fake normal `PAYMENT_CAPTURED` row.
3. **Caller responses:**
   - **Webhook:** a valid duplicate capture cannot be "un-captured"; return `200` so Razorpay stops retrying, but log and record reconciliation info (and do not fail with 500 unless DB write failed). Ensure no infinite retry.
   - **Verify:** the shopper's second payment did go through; returning `200 paid` hides a double charge and makes client navigate away, while erroring may worry/confuse. Admin should choose response/copy (recommended: return a distinct `409` code e.g. `DUPLICATE_PAYMENT_DETECTED` or `200` with explicit support message? See Questions). At minimum, verify must not return the same misleading success as a normal single capture without logging/flagging; no additional invoice queued; client should show appropriate message and prompt support/refund.
   - **Existing idempotency preserved:** repeated webhook/verify for the **same** already-captured payment (same `gateway_order_id`) continues returning paid/idempotent with no duplicate warning/audit; genuine late `payment.failed` remains ignored for captured/refunded rows (existing guard).
4. **Prevent the double capture at source too.** Tickets 04/07/08 fix overlap/lock/cleanup; ticket 03 voids les attempts on close. This ticket is the safety net and reconciliation policy when two attempts still capture.
5. **Optional DB defense:** add TiDB-safe migration creating unique indexes on `payments.gateway_order_id` and `payments.gateway_payment_id` (both nullable; MySQL/TiDB unique allows multiple NULLs) after checking for existing duplicates in production dump/data. Confirm with admin whether to include migration; if not, keep application-level detection. Do NOT add a unique constraint that breaks existing migration/dump expectations without updating `LATEST_SCHEMA.sql`/migration docs.

## Suggested implementation

### `applyCapturedPayment` lock + duplicate detection

- Change query/locking to lock the **order row first** (consistent with cancel/pay/cancel-payment routes), e.g.:

```sql
SELECT id, order_number, user_id, order_status, payment_status,
       order_refunded, payment_lock_until
  FROM orders
 WHERE id = (SELECT order_id FROM payments WHERE gateway_order_id = ? LIMIT 1)
 LIMIT 1
 FOR UPDATE
```

  or first look up `order_id` by `gateway_order_id` without lock, then `SELECT ... FROM orders WHERE id = ? FOR UPDATE`, then re-read the payment row by `gateway_order_id` / id `FOR UPDATE` (re-checking still exists/unchanged). Ensure the matched payment is still the one associated with the order and handle if row missing (return handled:false as today).
- Inside transaction after locks:
  1. Apply ticket 02 refunded/closed guards.
  2. Validate amount/currency (ticket 10 makes currency mandatory).
  3. Load matched payment row and check status:
     - If `row.status === "refunded"` or order refunded → ignored/refunded guard (ticket 02).
     - If `row.status === "captured"` and order is paid/refunded by this row → same-payment idempotent repeat: return handled:true, changed:false, duplicate:false (maybe ensure order paid if not? If row captured but order pending inconsistency, existing behavior may heal; decide).
     - Query sibling captured/refunded payment rows:

```sql
SELECT id, gateway_order_id, gateway_payment_id, status, amount
  FROM payments
 WHERE order_id = ?
   AND id <> ?
   AND status IN ('captured', 'refunded')
 ORDER BY created_at ASC, id ASC
 FOR UPDATE
```

  - If a sibling captured/refunded row exists (or `order.order_payment_status === 'paid'`/`'refunded'` with a different captured row), this is a duplicate capture.
   - Also handle `order_payment_status === 'paid'` with no sibling captured? Could be historical/refunded state; treat carefully: if matched row is not the original captured row and order already paid, do not falsely transition; log/reconcile.
- On duplicate:
  - Keep original payment/order state unchanged (order stays paid, original row untouched; `order_refunded` unchanged unless admin chooses otherwise).
  - Decide matched row persistence:
    - **Recommended transparent option:** update matched row with captured metadata (`status = 'captured'`, gateway_payment_id, method, paid_at, raw_response, failure_reason = NULL, updated_at) so the second real Razorpay capture is recorded (visible in admin payments), but do **not** write normal `PAYMENT_CAPTURED`; write duplicate warning/audit; do not queue invoice; return `{ handled: true, changed: false, duplicate: true, existingPaymentId, ... }`.
    - Alternative if admin wants admin summary net earned to exclude duplicates automatically: keep matched row `failed`/`created` with `failure_reason = 'Duplicate payment captured at Razorpay - refund required'` and gateway ids; but this would misrepresent payment status if admin filters captured; needs admin decision. Clearly document chosen policy.
  - Log structured error/warn with identifiers; optionally audit action if allowed.
- On normal first capture:
  - Existing behavior (ticket 02 guards added); `duplicate: false`.
- If duplicate policy involves refund/order_refunded:
  - Do not reuse cancellation refund flow blindly: `PATCH /api/manager/cancellation-refunds/[orderId]` expects cancelled/rejected order and marks **all** captured payments refunded? Verify exact SQL before reusing; a duplicate payment on an active paid order likely needs its own manual refund handling (admin question/out of scope if tooling). At minimum log + surface row so admin can refund excess in Razorpay dashboard and track manually.

### Callers

- `verify/route.ts`:
  - Check result.duplicate; do not queue invoice; return agreed response (e.g., 409 `DUPLICATE_PAYMENT_DETECTED` with message "A second payment was received for this order. Please contact support..." — exact wording admin). Still log server-side. If `result.handled === true && result.orderPaymentStatus === "paid"` currently succeeds; adjust.
  - Keep early idempotent return for same captured payment; if order has multiple captured rows and verify for original row, early return remains idempotent; for second row, its status likely captured if recommended persistence option — early check `payment.status === "captured" && order.payment_status === "paid"` would early-return success for duplicate row on retry! Need ensure early return considers whether this payment is the original/only captured row: query siblings or extend check to avoid treating duplicate row as normal idempotent. E.g. early return only when `(SELECT COUNT(*) FROM payments WHERE order_id=? AND status='captured') == 1` or when row matches original? If duplicate rows exist, early verify should return duplicate response consistently, not generic paid. Mention this edge.
- `webhooks/razorpay/route.ts`:
  - If `result.duplicate`, log warning; do not queue invoice (guard `!result.duplicate`); still return 200 `{ ok: true }` after persistence succeeds. If DB failure throw 500 for retry.
- `admin/payments/route.ts` / UI (optional but recommended):
  - Surface duplicate/excess payment rows clearly (e.g., show both `gateway_payment_id`s/status; if audit or failure_reason marker used, admin can see). Do not change summary unless admin decides duplicate rows shouldn't count as earned; likely actual cash received should count until refunded, but net earned inflated; admin question.

### Migration (optional, confirm)

- If approved: inspect `payments` for duplicate `gateway_order_id` / `gateway_payment_id` first; add `UNIQUE KEY uq_payments_gateway_order_id (gateway_order_id)` and `uq_payments_gateway_payment_id (gateway_payment_id)` (nullable columns; multiple NULL allowed). Create migration file under `src/lib/Database/Migrations` per `README_MIGRATIONS.md` and update `LATEST_SCHEMA.sql` dump accordingly. Register/verify migration mechanism per docs. Application must still detect distinct-payment duplicates (unique ids won't catch two different captured payments for one order).

## Constraints

- Follow `README_KEEP_IN_MIND_TIDB_DB.md`: short transactions, lock order consistent (orders first, then payments), query() not execute(), no external API calls in transaction.
- Follow `README_MIGRATIONS.md` if any schema change.
- Preserve ticket 02 refunded/closed guards and ticket 10 currency validation; do not regress normal capture idempotency or `applyFailedPayment`.
- Webhook remains 200 for valid events (including ignored/duplicate) and 500 for DB/helper failures; invoice queue failure still propagates 500 per existing contract when actually queued.
- No silent double invoice; no automatic Razorpay refund API (refunds are manual UPI per docs).
- Keep verify response shape documented (`VerifyPaymentResponse` / errors) and update client `OrdersClient.tsx` if new error code needs handling/copy (coordinate).

## Acceptance criteria

- [ ] Normal single capture (verify or webhook) behaves exactly as today: row captured, order paid, one audit, one invoice job, verify 200 paid.
- [ ] Same payment duplicate webhook/verify is still idempotent: no duplicate warning/audit, no extra invoice, appropriate paid response.
- [ ] Second distinct captured payment for already-paid order:
  - does not overwrite/alter the first captured payment row;
  - does not produce a second normal `PAYMENT_CAPTURED` audit or second invoice job;
  - is detected under concurrent arrival (order row lock serializes; only one claims paid transition);
  - logs structured duplicate details and returns `duplicate: true` (or equivalent);
  - persists/reflects the second capture according to chosen admin policy so it is traceable in admin payments/reconciliation;
  - verify returns agreed response (not normal single-capture success without flag); webhook returns 200 and does not fail/retry forever;
  - admin payments still shows both Razorpay payment ids (no hidden charge) and docs explain accounting/refund path.
- [ ] Refunded order late capture still blocked per ticket 02 (never flips refunded → paid/captured); closed unpaid order late capture blocked.
- [ ] Cancelled/rejected paid order awaiting refund (`payment_status='paid'`, `order_refunded=true`) with a second capture is handled safely (no corruption; duplicate logged/flagged).
- [ ] Optional DB migration (if approved) applies cleanly on a copy with existing data; no duplicate-key failure from existing test data; `LATEST_SCHEMA.sql` updated.
- [ ] Docs (`README_PAYMENTS.md`, `README_RAZORPAY_WEBHOOKS.md`), JSDoc updated for duplicate policy and responses.

## Test plan

1. **Normal idempotency:** accepted order + single payment row; send captured webhook twice / verify twice. Assert one captured row, one paid transition, one audit, idempotent success, no duplicate warning.
2. **Sequential duplicate captures:** seed order + payment row A/B (`created` or B `failed`). Deliver capture A then capture B via webhook. Assert order paid, row A captured, row B recorded per policy with duplicate flag/log, only one normal audit, no second invoice job, admin API shows both rows.
3. **Concurrent duplicate captures:** fire applyCapturedPayment/webhook for A and B concurrently (e.g. Promise.all or test script with slight delay); assert serialized outcome: A captures/order paid, B detected duplicate, no lost update, exactly one paid transition/audit.
4. **Verify duplicate row early-return edge:** after duplicate rows exist, call verify for row B; assert it returns duplicate response (not generic early paid success) and no invoice; verify for row A returns idempotent paid.
5. **Refunded guard integration:** refund order first, then capture A/B → both ignored per ticket 02; no duplicate resurrection.
6. **Closed paid + refund pending:** order paid + rejected + `order_refunded=true`, capture second attempt → first state untouched, duplicate flagged, no paid/refunded flip.
7. **Payment.failed late event:** after duplicate, send `payment.failed` for captured rows → existing guard leaves captured rows unchanged.
8. **Migration test (if approved):** run migration on test DB with one NULL and non-NULL ids, verify duplicate inserts rejected while multiple NULL rows allowed.

## Out of scope

- Preventing the overlap/race itself → tickets 03/04/07/08.
- Automatic Razorpay refund API / new partial-refund UI (unless admin expands scope; manual refunds are current model).
- Duplicate invoice job queue race → ticket 12 (but this ticket must not enqueue a second invoice for duplicates).

## Questions for admin

> Write your answer directly after each `Answer:` line. If left blank, the implementer should use the recommended option.

1. When a second distinct payment is captured for an already-paid order, how should the second `payments` row be persisted?
   - (a) Mark that row `captured` with gateway ids/raw response so admin sees both actual charges, plus duplicate log/audit, no second invoice (recommended: transparent record of money received; staff manually refunds excess in Razorpay dashboard),
   - (b) Keep that row `failed` with `failure_reason` noting duplicate capture/refund required, plus gateway ids? (would understate captured money in payment status filters),
   - (c) Add a new payment/order status or reconciliation table via migration to represent “duplicate/excess to refund” (more work; specify if wanted).
   **Answer:**

2. What should `POST /verify` return to the shopper when it detects their payment was a second/duplicate capture? 
   - (a) `409` with a distinct code (e.g. `DUPLICATE_PAYMENT_DETECTED`) and support/refund message (recommended; client shows error toast, no reload, admin contacts/refunds),
   - (b) `200` paid with normal success UI (not recommended — hides double charge), or
   - (c) other status/code/message specify.
   **Answer:**

3. Should a duplicate capture mark `orders.order_refunded = true` or enter the existing cancellation-refund page automatically, or stay out of that flow because the order is still active/paid? (Recommended: do **not** set `order_refunded` automatically; log/flag and handle excess refund manually unless you define a partial-refund flow.)
   **Answer:**

4. Do you want a new `audit_logs` action (e.g. `PAYMENT_DUPLICATE_CAPTURED`) via TiDB migration, or is structured error logging + `payments` row visibility/`raw_response` enough for now? (Recommended: structured log + visible payment row first; add audit action only if admin needs it in audit UI.)
   **Answer:**

5. Should we add unique indexes on `payments.gateway_order_id` and `payments.gateway_payment_id` as defense in depth? (Recommended: yes if current production data has no duplicates; requires migration + dump update. If no, rely on application checks.)
   **Answer:**

6. Should admin payments summary (`capturedAmount`/`netEarned`) exclude duplicate excess captures until refunded, or keep counting all `captured` rows as money received? (Recommended: keep counting actual captured rows until manually refunded, but surface duplicate marker/alert so admin knows to refund; define preferred display if changed.)
   **Answer:**
