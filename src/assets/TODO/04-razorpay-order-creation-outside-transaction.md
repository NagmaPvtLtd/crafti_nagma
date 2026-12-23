# 04 — Razorpay order creation runs inside a locked DB transaction and has no timeout

- **Priority:** High
- **Area:** Payments / database transactions / Razorpay client
- **Affected files:**
  - `src/app/api/user/orders/[orderId]/pay/route.ts` (transaction starts line 138, `FOR UPDATE` lines 140–151, Razorpay call lines 222–234, lock/insert/commit lines 249–273)
  - `src/utils/Payment/razorpay.util.ts` (`razorpayRequest`, lines 49–77 — `fetch` has no timeout/signal)
  - `src/app/api/user/orders/[orderId]/verify/route.ts` (uses `razorpayRequest` for fetch/capture)
  - Related docs: `src/assets/docs/README_KEEP_IN_MIND_TIDB_DB.md` §9
- **Related tickets:** `01-payment-retry-duplicate-receipt.md`, `08-payment-lock-shorter-than-checkout.md`
- **Status:** Open — verified against code on 2026-12-23

## Code verification (2026-12-23)

- **Result: REAL.** `POST /pay` opens a transaction and holds `SELECT ... FOR UPDATE` on the order row while awaiting `razorpayRequest("/orders")`. `razorpayRequest()` in `src/utils/Payment/razorpay.util.ts` calls `fetch` with no timeout/`AbortSignal`, and network errors are not wrapped in `RazorpayApiError`, so they fall through to `500 SERVER_ERROR`.
- No reservation, timeout or orphan handling exists yet.
- Per admin answers: pick the timeout yourself and return `502 RAZORPAY_ERROR`, ignore orphan Razorpay orders (no reconciliation tool), allow immediate retry (the webhook settles paid state), and reserve the attempt/lock before the external call.

## Summary

`POST /api/user/orders/[orderId]/pay` calls Razorpay's `POST /orders` **inside** a database transaction while holding the order row with `SELECT ... FOR UPDATE`. `razorpayRequest()` uses `fetch` with no timeout.

Problems:

1. **Lock/connection held across a slow external call:** If Razorpay is slow or hangs, the order row and DB connection stay locked, blocking:
   - shopper cancel (`UPDATE orders` waits on the row lock),
   - `cancel-payment` (`SELECT ... FOR UPDATE` on the order),
   - manager cancellation approval,
   - webhook/verify `applyCapturedPayment()` (locks payment/order rows).
     TiDB Cloud has transaction duration limits, and `README_KEEP_IN_MIND_TIDB_DB.md` explicitly says: _Never span an external API call, a payment provider, a file upload or a user interaction with an open transaction._ Pool exhaustion can follow if many Pay clicks hang.
2. **Orphaned Razorpay order:** If Razorpay successfully creates the order but any later step in the transaction fails (order update, payment insert, validation, commit / transient TiDB error), the route rolls back and returns `502`/`500`, leaving a real Razorpay order with no local `payments` row. Combined with ticket 01 (reused receipt), future retries also fail; even after ticket 01, repeated attempts accumulate unreferenced Razorpay orders.
3. **No timeout:** `razorpayRequest()` has no `AbortSignal`/timeout; a hung TCP connection can hold the request (and currently the DB lock) indefinitely until platform timeout.

## Current behavior / root cause

`pay/route.ts`:

```ts
await conn.beginTransaction();
const [orderRows] = await conn.query<OwnOrderRow[]>(
  `SELECT ... FROM orders WHERE id = ? AND user_id = ? LIMIT 1 FOR UPDATE`,
  [orderId, userId],
);
// ... validate ...
const razorpayOrder = await razorpayRequest<RazorpayOrder>("/orders", {
  method: "POST",
  body: JSON.stringify({ amount: amountPaise, currency: "INR", receipt: order.order_number, ... }),
});
// ... update orders lock, insert payments, commit ...
```

`razorpay.util.ts`:

```ts
const response = await fetch(`${RAZORPAY_API_BASE}${path}`, {
  ...init,
  headers: { ... },
  cache: "no-store",
});
```

No `signal`, no timeout wrapper, and network errors are not converted to `RazorpayApiError` (so the route's catch falls through to `500 SERVER_ERROR` instead of `502 RAZORPAY_ERROR` for a fetch failure).

Also note the 5-minute lock (`orders.payment_lock_until`) is only written **after** Razorpay responds (line 249), so if we simply move the Razorpay call outside the transaction without first reserving the lock, two Pay clicks could both pass the lock check and create two Razorpay orders.

## Expected behavior

- No DB transaction or row lock is held while calling Razorpay (or any external HTTP API).
- Payment creation has a bounded timeout; slow/hung Razorpay calls fail within that timeout, release the order lock/reservation, and return a clean error (`502 RAZORPAY_ERROR` or agreed `504` — see question).
- Concurrent Pay Now requests for the same order cannot both create Razorpay orders:
  - the order lock/reservation must be established **before** the external call,
  - a second request while creation is in progress gets `409 PAYMENT_IN_PROGRESS` (or equivalent).
- The DB row exists (or attempt id/receipt is logged) before/around the external call so a successful Razorpay order can be tied to the local order and reconciled if the final DB write fails.
- If the order is cancelled/closed while the Razorpay call is in flight, the resulting checkout must not resurrect the order; the attempt should be failed/ignored and the orphan Razorpay order logged/recorded for reconciliation.
- Orphan handling: log structured identifiers (`orderId`, `orderNumber`, local `paymentId`, `razorpayOrderId` if known, `receipt`, stage/error), and keep notes containing `orderId`/`orderNumber`/`paymentId` so support can find it in Razorpay dashboard.
- Retrying after a timeout/DB failure works (with unique receipt per attempt — ticket 01).

## Suggested implementation

### 1. Two-phase payment attempt (no external call inside transaction)

**Phase A — reserve attempt (short transaction):**

1. `beginTransaction()`, `SELECT ... FROM orders WHERE id = ? AND user_id = ? FOR UPDATE`.
2. Run existing checks (order exists, `payment_status !== 'paid'`, `order_status === 'accepted'`, lock not active).
3. Mark stale `created`/`authorized` rows failed (existing lines 197–206).
4. Validate payable amount (paise).
5. Generate `paymentId = generateULID("pay")` now.
6. Reserve the attempt without holding the transaction:
   - set `orders.payment_lock_until` to a reservation deadline (enough for the Razorpay call timeout; or use ticket 08's final window if you also extend it in Phase B),
   - insert a `payments` row as `created` with `gateway_order_id = NULL` (column is nullable in `LATEST_SCHEMA.sql` line 527), amount, currency `INR`, `created_at`.
   - Decide whether to flip `orders.payment_status` from `failed` to `pending` here or in Phase B (Phase B on success is safer so a failed create doesn't change it; but check existing UI expectations).
7. `commit()`, release connection.

**External call (no DB connection held):**

8. Call `razorpayRequest<RazorpayOrder>("/orders", { method: "POST", body: JSON.stringify({ amount, currency: "INR", receipt: paymentId (or agreed unique receipt), notes: { orderId, orderNumber, userId, paymentId } }), ... })`.
9. Validate returned `id`, `amount`, `currency` as today.

**Phase B — finalize attempt (short transaction):**

10. `beginTransaction()`, lock order row `FOR UPDATE`.
11. Re-read the `payments` row by `paymentId` (and optionally `FOR UPDATE`).
12. Verify the attempt is still valid:
    - payment row still `created` (not marked `failed` by cancel/cancel-payment),
    - order still `accepted` and not `paid`,
    - lock still belongs to this attempt / not superseded by a newer attempt (compare stored lock timestamp / active attempt).
      If cancelled/closed or superseded: rollback or mark this payment row failed, log the orphan Razorpay order, and return an appropriate conflict (e.g. `409 ORDER_NOT_PAYABLE` / `PAYMENT_IN_PROGRESS`); do **not** return checkout config.
13. Update `payments` row with `gateway_order_id = razorpayOrder.id`.
14. Update order: set final `payment_lock_until` (coordinate ticket 08: must be measured from now/response time and outlive checkout timeout + buffer), set `payment_status` `failed → pending` if still failed, `updated_at`.
15. `commit()`, release connection, return existing `InitiatePaymentResponse`.

**Failure/compensation path:**

- If external call fails/times out (no/uncertain Razorpay order): best-effort short transaction to mark the reserved payment row `failed` (with reason), clear `payment_lock_until` **only** if this attempt still owns the lock and no other active payment exists; preserve order status/closed state. If timeout occurred after request may have reached Razorpay, log as ambiguous/orphan-risk with `paymentId`/receipt.
- If Phase B fails after Razorpay order exists: log structured orphan details with `razorpayOrderId` and `paymentId`; best-effort mark row failed/release lock if safe; return error. Do not leave the lock stuck longer than the reservation deadline.
- Avoid clearing a lock taken over by a newer attempt (fencing check on lock timestamp or attempt/payment id).

### 2. Add timeout to `razorpayRequest`

- Add a default request timeout (e.g. 10–15 seconds; env-configurable such as `RAZORPAY_REQUEST_TIMEOUT_MS`, or accept per-call `timeoutMs`/`signal` in `RequestInit`).
- Use `AbortSignal.timeout(ms)` or `AbortController` + `setTimeout` + `finally clearTimeout` (do not leak timers).
- Catch abort/network errors and surface a typed error (`RazorpayApiError` with useful message/status or a dedicated timeout error) so `pay`/`verify` routes map them to `502 RAZORPAY_ERROR` (or `504` if chosen) instead of `500 SERVER_ERROR`; log `err.name`/code.
- Remember verify route also calls `razorpayRequest` for GET payment and POST capture; a timeout applies there too (verify should fail cleanly and remain retryable).

### 3. Orphan reconciliation

- Minimum: structured `console.error` with orderId, orderNumber, paymentId, razorpayOrderId (if known), receipt, stage, and error; include `paymentId` in Razorpay notes.
- Optional (confirm with admin): store/log in a reconciliation table or support lookup by receipt/id; reuse existing Razorpay order for same receipt only if admin chooses that design in ticket 01. Do not add a migration unless needed and TiDB-safe (`README_MIGRATIONS.md`).

## Constraints

- Follow `README_KEEP_IN_MIND_TIDB_DB.md` §9 (no external API inside transaction; keep transactions short; transient retries outside transaction) and `README_MIGRATIONS.md` if adding any schema.
- Approval/validation reads still need locking/serialization with cancellations (ticket 03).
- All DB calls use `query()`, never `execute()`.
- Keep `payments.gateway_order_id` nullable handling safe; verify/webhook select by `gateway_order_id` only after checkout config is returned, so null during Phase A should not be observable to them.
- Keep existing API response shape and error codes where possible; update JSDoc and `README_PAYMENTS.md`.

## Acceptance criteria

- [ ] No DB transaction or connection is held while `razorpayRequest` is in flight (verified by code structure and a slow/mocked Razorpay test).
- [ ] `razorpayRequest` has a bounded timeout; a hanging request rejects within the configured timeout and is mapped to a clean API error (not unhandled 500).
- [ ] While slow Razorpay create is in flight, another request can update/lock the order (cancel / cancel-payment / manager action) without waiting for the Razorpay call.
- [ ] Concurrent Pay Now clicks: only one Razorpay order is created; the other gets `409 PAYMENT_IN_PROGRESS` (or equivalent) and no duplicate active payment rows.
- [ ] Retry after Razorpay error/timeout succeeds with a unique receipt (ticket 01) and clean DB state (no stuck lock/created row).
- [ ] If Razorpay order is created but DB finalization fails: error returned, attempt recorded/logged with identifiers, no active lock left behind (or expires safely), orphan logged for reconciliation.
- [ ] If order is cancelled/closed between Phase A and Phase B, order remains closed, client does not receive checkout config for the dead attempt, and orphan Razorpay order is logged.
- [ ] Verify/webhook flow still works end-to-end after `gateway_order_id` is set in Phase B.

## Test plan

1. **Slow Razorpay:** mock/delay `POST /orders` (e.g. local fetch mock or temporary route injection) > timeout; assert pay returns timeout error within bound, lock not held longer, and during the call a cancel-payment request completes without waiting on an open transaction.
2. **Concurrency:** fire two `POST /pay` concurrently; assert one Razorpay `POST /orders` call, one active payment row, second response `409 PAYMENT_IN_PROGRESS`.
3. **DB failure after Razorpay success:** simulate Phase B/commit failure; assert 5xx response, payment row failed/no active lock, structured orphan log includes paymentId + razorpayOrderId + receipt; next Pay Now succeeds with a different receipt.
4. **Cancel during call:** start pay with delayed Razorpay mock, approve cancel in parallel; when Razorpay returns, assert order remains rejected, no checkout payload returned, orphan logged, payment row not active.
5. **Timeout ambiguity:** mock abort after request could have reached Razorpay; assert log marks ambiguous/orphan-risk and lock is released cleanly.
6. **Verify timeout:** mock Razorpay GET/capture hang; assert verify returns 502/504 within timeout, remains retryable.
7. **Normal happy path:** accepted order → pay → response, `payments` row has gateway_order_id, verify/webhook marks paid.

## Out of scope

- Unique receipt design itself → ticket 01 (coordinate; receipt can use `paymentId` generated in Phase A).
- Lock vs checkout timeout durations → ticket 08.
- Duplicate captured payment policy → ticket 09.
- Automatic refund/void of orphan Razorpay orders (no local payment) → admin decision; minimum is structured logging + notes.

## Questions for admin

> Write your answer directly after each `Answer:` line. If left blank, the implementer should use the recommended option.

1. What timeout should `razorpayRequest` use (e.g. 10s, 15s, env-configurable)? And on timeout should the API return `502 RAZORPAY_ERROR` (consistent with current errors) or a distinct `504`/timeout error? (Recommended: env default 15s, map to `502 RAZORPAY_ERROR` unless you want distinct code.)
   **Answer:** When the user tries to click on the pay now button, I have given 5 minutes for the user to complete the transaction. So consider this and then decide yourself what the timeout should be and then use that timeout to show the 502 razor pay error. Okay, I will leave this up to you which whatever you want to whatever time you want to use

2. For orphan Razorpay orders (created but no active local checkout returned), do you want only structured logs + `paymentId` in notes for manual reconciliation, or a dedicated reconciliation/admin tool/table? (Recommended: logs + notes now; add tooling later if volume warrants.)
   **Answer:** When the user click on pay now button, and then abandons that payment for example closes the browser. So that will have a orphan raiser pay order okay. So we will not do anything about it to be honest. We will just leave it as it is. So yeah do not do anything. And yeah if it comes to that. I will personally look it up into the database myself. That how many orphan orders there are don't do anything.

3. If a Razorpay call times out, is the shopper allowed to immediately retry Pay Now after the lock is released (which may create another Razorpay order if the first request actually succeeded), or should we keep a short cooldown? (Recommended: release lock promptly; ticket 01 unique receipt handles retry; ticket 09 detects duplicate captures if both somehow paid.)
   **Answer:** Why the timeout thing is very concerning because if I have indicated a webhook as well so the webhook is also returning the status that it has been paid and if it has been paid then we will mark the order as paid. Then we do not care about if the lock is released or not or shit has happened or not. What is the cooldown or stuff it does not fucking matter

4. Is it okay that the Phase A reservation briefly sets `payment_lock_until` before Razorpay responds (so a concurrent click gets `409 PAYMENT_IN_PROGRESS`)? (Recommended: yes.)
   **Answer:** yes
