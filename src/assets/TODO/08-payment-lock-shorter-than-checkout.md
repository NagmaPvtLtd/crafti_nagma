# 08 — Payment lock can expire before Razorpay Checkout closes, allowing overlapping payments

- **Priority:** Medium
- **Area:** Payments / payment lock timing / checkout timeout
- **Affected files:**
  - `src/app/api/user/orders/[orderId]/pay/route.ts` (lock timestamp at lines 249–261; computed after Razorpay call lines 222–234)
  - `src/app/(components)/Pages/Dashboard/OrdersClient.tsx` (`timeout` option line 389, `RAZORPAY_CHECKOUT_TIMEOUT_SECONDS`)
  - `src/utils/Payment/paymentLock.util.ts` (`PAYMENT_LOCK_MINUTES = 5`, `PAYMENT_LOCK_MS`)
  - `src/utils/Payment/razorpayCheckout.util.ts` (`RAZORPAY_CHECKOUT_TIMEOUT_SECONDS = PAYMENT_LOCK_SECONDS`)
  - `src/app/api/user/orders/[orderId]/cancel-payment/route.ts` (expiry cutoff from `PAYMENT_LOCK_MS`, lines 132–135)
  - Docs: `src/assets/docs/Project_Based/README_PAYMENTS.md` lines 56–83
- **Related tickets:** `01-payment-retry-duplicate-receipt.md`, `04-razorpay-order-creation-outside-transaction.md`, `07-checkout-failure-state-keeps-lock.md`, `09-duplicate-captured-payments.md`
- **Status:** Open — verified against code on 2026-12-23

## Code verification (2026-12-23)

- **Result: REAL.** `src/utils/Payment/paymentLock.util.ts` sets `PAYMENT_LOCK_MINUTES = 5` and `PAYMENT_LOCK_SECONDS = 300`; `razorpayCheckout.util.ts` sets `RAZORPAY_CHECKOUT_TIMEOUT_SECONDS = PAYMENT_LOCK_SECONDS` (300s). `pay/route.ts` writes `payment_lock_until` only after the Razorpay call returns. There is no buffer, so the server lock expires before/alongside the Checkout timeout. `cancel-payment/route.ts` uses `PAYMENT_LOCK_MS` for its stale-row cutoff.
- Still to do: split checkout timeout and server lock with a buffer, set the lock at finalization, keep `cancel-payment` aligned, update docs.

## Summary

The server payment lock and Razorpay Checkout timeout are both 5 minutes, but they do **not start at the same instant**:

- Server lock: `lockUntil = Date.now() + PAYMENT_LOCK_MS` is computed **after** the Razorpay `POST /orders` call returns (and, before ticket 04, after a full round trip that may be slow).
- Razorpay Checkout: `timeout: RAZORPAY_CHECKOUT_TIMEOUT_SECONDS` (300s) starts when the Checkout modal actually opens in the browser, which happens after `/pay` response is parsed, React state updates, Razorpay constructor/`checkout.open()` runs.

So the lock expires **before** (or at best almost simultaneously with) Checkout's own timeout. If the shopper reloads or opens a second tab near the boundary, the server sees the lock expired and allows a new `/pay` attempt — creating a new Razorpay order and checkout while the first Checkout can still complete. Razorpay's timeout is not guaranteed to be observed at the exact millisecond, network/clock skew adds delay, and the old checkout may still accept a payment around/after its timeout. The result can be two captured payments for one order (ticket 09) or a late capture trying to mutate a failed/stale payment row.

There is also a second-order issue: when the lock is free, `pay/route.ts` marks every active `created`/`authorized` row failed with "Payment session timed out" and creates a new row — so an old still-open Checkout's `gateway_order_id` points to a now-failed row; if that old Checkout completes, `applyCapturedPayment` will flip the failed row back to captured (subject to ticket 02/09 guards).

## Current behavior / root cause

### 1. Lock deadline starts after Razorpay creation, not when checkout opens

`pay/route.ts`:

```ts
const razorpayOrder = await razorpayRequest<RazorpayOrder>("/orders", {...});

// ... validation ...

const lockUntil = formatSqlDateTime(new Date(Date.now() + PAYMENT_LOCK_MS));

await conn.query(
  `UPDATE orders
      SET payment_lock_until = ?,
          payment_status = CASE ... END,
          updated_at = ?
    WHERE id = ?`,
  [lockUntil, now, orderId],
);
```

- The lock is set only at the end of the route, after the external Razorpay call.
- `OrdersClient.tsx` only calls `new Razorpay(options)` and `checkout.open()` **after** the axios response returns.
- Any Razorpay API latency (often hundreds of ms, seconds on a bad network) means the lock's 5 minutes expire **before** Checkout's 5-minute timeout. Browser/network latency after response adds more gap.

### 2. Client and server share the same constant

- `paymentLock.util.ts`: `PAYMENT_LOCK_MINUTES = 5` → 300s / 300000ms.
- `razorpayCheckout.util.ts`: `RAZORPAY_CHECKOUT_TIMEOUT_SECONDS = PAYMENT_LOCK_SECONDS` → 300s.
- `OrdersClient.tsx`: `timeout: RAZORPAY_CHECKOUT_TIMEOUT_SECONDS`.
- Because both are exactly 300s and start at different times, there is **no safety margin** where the server still blocks retries after Checkout closes.
- Razorpay docs treat `timeout` as the checkout session timeout; closing/expiry behavior at the boundary should be assumed to have some latency, and the server must remain locked past that point.

### 3. Lock expiry frees attempt creation while old attempt can still settle

`pay/route.ts` lines 175–206:

- If `payment_lock_until <= now`, request proceeds.
- It marks all `created`/`authorized` payment rows failed with reason `'Payment session timed out'`.
- It then creates a new Razorpay order and `payments` row.

At the boundary, the old Checkout is still open or just completing. The new attempt resets lock to +5 min and inserts new row. If the old checkout's payment is captured, webhook/verify matches the **old** `gateway_order_id`, updates the old row from `failed` to `captured`, and `applyCapturedPayment` marks order paid (and locks cleared) even though a newer checkout is open; then the new checkout can also complete, producing two captured rows. Even with ticket 02's guard, the old capture on a paid order is treated as duplicate (ticket 09) — real double charge risk.

### 4. `cancel-payment` expiry cutoff also assumes exact 5-minute window

`cancel-payment/route.ts` computes:

```ts
const lockCutoff = formatSqlDateTime(new Date(Date.now() - PAYMENT_LOCK_MS));
```

and marks active payment rows older than 5 minutes failed with "Payment session timed out". If server lock is changed to a longer duration (recommended below) while this stays hardcoded to `PAYMENT_LOCK_MS`, `cancel-payment` could mark a still-valid attempt row as timed out **before** the lock expires if the payment row is older than lock duration from pay time. If lock duration is decoupled from checkout timeout, this cutoff must be decoupled too (either use a dedicated stale-payment timeout constant/created_at check aligned with lock duration, or only apply after lock is expired). Conversely if client checkout timeout stays 300s and lock becomes 360s, payment rows older than 300s could be considered stale only when lock has expired; currently `cancel-payment` called at dismissal after 300s would mark row failed and may clear lock only if active count zero — that's desired on checkout close, but the generic "expired" cleanup should use the lock expiry semantics, not equal client timeout blindly.

### Reproduction (timeline)

1. Shopper clicks **Pay Now**. `POST /pay` takes e.g. 8 seconds at Razorpay; `lockUntil = T0 + 5:00` where T0 is response completion. Response arrives T0; checkout opens at T0 + ~0.5s with `timeout: 300`.
2. Checkout's timeout is at about T0 + 300.5s; server lock expires at T0 + 300s.
3. At ~T0 + 300s, shopper (or another tab) reloads `/dashboard/orders`; server sees lock expired, creates new Razorpay order #2 and new `payments` row, marks old row failed, sets lock +5m.
4. Old Checkout completes (shopper pays just as timeout hits / network delay) while new Checkout opens.
5. Both payments can be captured: old webhook matches old `gateway_order_id`, marks old row captured + order paid; new checkout webhook matches new `gateway_order_id` too → double capture/duplicate (ticket 09). Actual behavior today: likely order paid twice or refunded state broken.

## Expected behavior

1. **Server lock must strictly outlive the checkout session.**
   - Define separate constants:
     - `RAZORPAY_CHECKOUT_TIMEOUT_SECONDS` = 300 (Checkout session duration; could be configurable).
     - `PAYMENT_LOCK_MS` = `(RAZORPAY_CHECKOUT_TIMEOUT_SECONDS + PAYMENT_LOCK_BUFFER_SECONDS) * 1000`, with a safety buffer covering Pay API latency, client rendering delay, Razorpay timeout/close latency, and clock skew (suggested 60–120 seconds; admin to confirm exact value).
   - Better: lock deadline should be anchored at the **end of successful `/pay` response/checkout-open expectation** (when ticket 04 finalizes attempt after Razorpay returns), i.e. `finalizeTime + checkoutTimeout + buffer`. Before ticket 04, simply compute +buffer after Razorpay response still helps vs client open, but ticket 04's Phase A reservation must not use a short lock that expires during external call.
   - If lock is reserved before Razorpay call (ticket 04), Phase B must extend it to the full `now + PAYMENT_LOCK_MS` after Razorpay order is created/returned, before releasing transaction.
2. **Client `timeout` must be strictly shorter than server lock** by the buffer (e.g. Checkout `timeout: 300`, server lock 360–420s), so Razorpay closes the modal while server still blocks a new attempt.
3. **No overlapping active checkout from page state/other tab during the lock window.**
   - During the whole lock, `/pay` returns `409 PAYMENT_IN_PROGRESS` (existing).
   - After lock expiry, old Checkout is guaranteed closed by Razorpay before new Pay Now accepted.
4. **`cancel-payment` aligns with the new durations.**
   - It should fail only the targeted closing attempt (when `razorpayOrderId` provided) immediately; the generic "timed out" stale row cleanup must use a cutoff aligned with `PAYMENT_LOCK_MS` (or only clear rows when the order lock has expired), not a hardcoded 300s. Ensure a live attempt with a 6-minute lock is not marked timed out at minute 5 by a different cleanup call.
   - When checkout closes normally at 300s, `cancel-payment` marks its row failed and clears lock (if no other active rows), allowing immediate retry — that is intended and should remain.
5. **Existing UX timing message stays sensible.** `retryAfterMinutes` from remaining lock (ceil) now can show 6–7 minutes right after an abandoned tab; consider wording "up to N minutes" or keep existing ceil minutes (admin question). The lock should still expire on its own if tab closes without cancel-payment.
6. **Documentation updated** (`README_PAYMENTS.md` 5-minute window section, `paymentLock.util.ts`, `razorpayCheckout.util.ts`, `OrdersClient.tsx` comments) to describe checkout timeout vs server lock + buffer, and not claim both are identical 5 minutes unless constants truly match.

## Suggested implementation

### Constants

- `src/utils/Payment/paymentLock.util.ts`:
  - Keep `PAYMENT_LOCK_MINUTES` exported if other code uses it, but update value/logic:
    - Option A: add `RAZORPAY_CHECKOUT_TIMEOUT_SECONDS = 300` in paymentLock.util or checkout util and define `PAYMENT_LOCK_SECONDS = RAZORPAY_CHECKOUT_TIMEOUT_SECONDS + PAYMENT_LOCK_BUFFER_SECONDS` (e.g. buffer 60 or 120), `PAYMENT_LOCK_MS = PAYMENT_LOCK_SECONDS * 1000`.
    - Avoid circular imports: checkout util currently imports `PAYMENT_LOCK_SECONDS` from paymentLock.util; keep that import, define checkout timeout constant separately and ensure no cycle. E.g. in `paymentLock.util.ts`: `export const RAZORPAY_CHECKOUT_TIMEOUT_SECONDS = 300; export const PAYMENT_LOCK_BUFFER_SECONDS = 60; export const PAYMENT_LOCK_SECONDS = RAZORPAY_CHECKOUT_TIMEOUT_SECONDS + PAYMENT_LOCK_BUFFER_SECONDS;` and in `razorpayCheckout.util.ts` re-export/import it. Check all imports of `PAYMENT_LOCK_MINUTES` / `PAYMENT_LOCK_SECONDS` before changing.
  - `PAYMENT_LOCK_MINUTES` used in docs/UI? Search usages; if used only for display, compute from `PAYMENT_LOCK_SECONDS / 60` (can be fractional minutes) or add `PAYMENT_LOCK_LABEL_MINUTES`. Ensure `pay/route.ts` `retryAfterMinutes` computed from timestamp still works.

### `pay/route.ts` (coordinate with ticket 04)

- Without ticket 04, moving `lockUntil` computation after Razorpay response already exists; with buffer in `PAYMENT_LOCK_MS`, it outlives checkout by buffer. But lock still isn't set before external call, so concurrent clicks can race (ticket 04 handles reservation). Ticket 04's Phase A should reserve with at least a reservation deadline and Phase B must set final `lockUntil = now + PAYMENT_LOCK_MS` using the updated constant. Do not let Phase A's reservation expire while Razorpay call is in flight (reservation deadline >= Razorpay timeout + margin).
- Make sure `created_at`/timestamp format and `Date.parse(... + "Z")` UTC handling remain correct; consider testing remaining time around boundary.
- When lock expired and stale rows are failed, this remains as today; with timeout/buffer, old checkout should already be closed.

### `cancel-payment/route.ts`

- Review hardcoded `lockCutoff = now - PAYMENT_LOCK_MS`: with new `PAYMENT_LOCK_MS`, rows are considered stale only after full lock duration. When targeted `razorpayOrderId` close happens at 300s, explicit update at lines 137–150 marks that row failed regardless of age; then active count is 0 → clears lock. Good.
- If no `razorpayOrderId` is sent (empty body clears every active attempt), ensure behavior is intentional (admin question: should optional empty body still clear all attempts now that lock length > checkout? It is documented; probably keep).
- Update JSDoc/comments referencing 5 minutes where needed.

### `OrdersClient.tsx` / checkout util

- Keep `timeout: RAZORPAY_CHECKOUT_TIMEOUT_SECONDS` (e.g. 300), no client setTimeout needed.
- Update comments to say server lock is checkout timeout + buffer.
- Ensure `paymentLock` message `retryAfterMinutes` isn't confusing; optional adjust copy or pass buffer.

### Documentation

- Update `README_PAYMENTS.md`:
  - Section "5-minute payment window" rename/describe "Payment window: checkout timeout + server lock buffer".
  - Explain checkout timeout = 300s, lock = 360s/420s (whatever chosen), why.
  - Update `cancel-payment` expired row cutoff description.
- Update JSDoc in `pay/route.ts` and `cancel-payment/route.ts`.

## Constraints

- Follow `README_KEEP_IN_MIND_TIDB_DB.md` (no external API call inside transaction; ticket 04 handles moving Razorpay call out; coordinate changes so they don't conflict).
- Use `query()`, never `execute()`.
- Do not make client the source of truth for the lock; server lock remains `orders.payment_lock_until`.
- Keep existing API error code `PAYMENT_IN_PROGRESS` and response shape (`retryAfterMinutes`).
- If env-configurable constants are added, validate/number fallback and document env var; keep sensible defaults.

## Acceptance criteria

- [ ] Server lock duration is strictly greater than Razorpay Checkout timeout by an explicit safety buffer (e.g. 360s+ lock vs 300s checkout). Constants are derived from one source so they cannot silently stay equal.
- [ ] `pay/route.ts` sets `payment_lock_until` such that a checkout opened immediately after response is guaranteed to be closed before the lock expires, including Pay API latency.
- [ ] `OrdersClient.tsx` Checkout `timeout` remains shorter than server lock and uses the shared constant.
- [ ] At lock boundary, a reload/second-tab Pay Now click is refused (`409 PAYMENT_IN_PROGRESS`) for at least the buffer after Checkout timeout; no new Razorpay order row created while old Checkout could still capture.
- [ ] `cancel-payment` with the closing attempt's `razorpayOrderId` marks only that attempt failed and releases the lock immediately if no active rows remain, even though the lock duration is longer than checkout timeout.
- [ ] `cancel-payment` stale-row cleanup does not mark a still-active attempt failed at 5 minutes when the server lock is still valid under the new longer window.
- [ ] With ticket 01, shopper can retry immediately after checkout closes and cleanup runs; with lock left to expire, retry works after full lock duration.
- [ ] Docs/JSDoc/comments updated; no stale "both are 300s" claim.

## Test plan

1. **Constant relationship:** unit/assert `PAYMENT_LOCK_MS > RAZORPAY_CHECKOUT_TIMEOUT_SECONDS * 1000` by at least buffer.
2. **Lock at response time:** call `/pay` with a mocked slow Razorpay create (e.g. 3s delay); record response time and `payment_lock_until`; assert lock expiry ≈ response time + lock duration, and Checkout timeout (simulated) ends before lock expiry.
3. **Boundary retry blocked:** seed order with `payment_lock_until` now + buffer; call `/pay`; assert 409 `PAYMENT_IN_PROGRESS`, no new Razorpay order/payment row.
4. **Lock expired:** seed expired lock + created row; call `/pay` (with ticket 01 fix/mock); assert old row failed reason timed out, new row created, `payment_lock_until` extended.
5. **cancel-payment close at 300s:** seed row created 301s ago but lock still valid (~360s) and matching `razorpayOrderId`; call cancel-payment with that id → row failed reason "Checkout cancelled by shopper", active count 0, lock cleared, `cleared: 1`.
6. **cancel-payment stale cleanup safety:** seed row created e.g. 301s ago with lock still valid and call cancel-payment **without** matching id (or simulate another attempt close) → verify new longer cutoff prevents premature "timed out" failure if that is intended; align test with chosen cutoff semantics.
7. **Entire flow:** open Checkout, let it timeout at 300s (or simulate dismiss), cleanup clears lock; retry Pay Now works immediately after close. Without cleanup, retry blocked until lock expiry.

## Out of scope

- Unique receipt per attempt → ticket 01.
- Moving Razorpay call out of transaction and request timeout → ticket 04.
- Duplicate capture policy when two attempts both pay → ticket 09.
- Client verify-failure cleanup bugs → ticket 07.

## Questions for admin

> Write your answer directly after each `Answer:` line. If left blank, the implementer should use the recommended option.

1. How much buffer should the server lock add beyond the 300s Checkout timeout? Suggested 60s (lock = 6 minutes) or 120s (lock = 7 minutes); account for Razorpay closure latency and users on slow networks. (Recommended: 60s default, optionally env-configurable `PAYMENT_LOCK_BUFFER_SECONDS`.)
   **Answer:**

2. Should `RAZORPAY_CHECKOUT_TIMEOUT_SECONDS` stay 300s (5 minutes) for shoppers, with only the server lock extended, or should checkout timeout itself change? (Recommended: keep checkout at 300s; extend server lock only.)
   **Answer:**

3. When an abandoned checkout leaves the lock until expiry, `409 PAYMENT_IN_PROGRESS` currently says "Please try again after N minute(s)" with `Math.ceil`. With lock = 6 minutes, a fresh abandoned attempt may say 6 minutes. Is that acceptable, or do you want wording like "up to N minutes" / shorter display? (Recommended: keep numeric ceil, optionally adjust message if UI copy needs it.)
   **Answer:**

4. Should `cancel-payment` with an empty body still clear **all** active attempts for the order (current documented behavior), or should it require/no-op without `razorpayOrderId` now that overlapping attempts should be rare? (Recommended: keep backward-compatible behavior; client always sends the id.)
   **Answer:**

5. Is `payments.created_at`-based stale detection in `cancel-payment` still desired at all, or should the endpoint only mark the explicitly closed attempt and clear the lock when the DB lock has expired? (Recommended: target explicit attempt always; only fail other stale rows when the order lock is actually expired, not simply older than a checkout timeout.)
   **Answer:**
