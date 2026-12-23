# 07 — Failed payment/verify leaves the order lock active and Pay Now enabled too early

- **Priority:** Medium
- **Area:** Shopper UI / payment lock lifecycle
- **Affected files:**
  - `src/app/(components)/Pages/Dashboard/OrdersClient.tsx` (`verifyPayment`, lines 329–353; `cancelPendingPayment`, lines 313–327; `handlePay`, lines 355–439)
  - Server reference: `src/app/api/user/orders/[orderId]/cancel-payment/route.ts` (clears lock when checkout closes)
  - Server reference: `src/app/api/user/orders/[orderId]/verify/route.ts` (`409 PAYMENT_FAILED`, `409 PAYMENT_NOT_APPLIED`, 502/500 responses)
- **Related tickets:** `01-payment-retry-duplicate-receipt.md`, `04-razorpay-order-creation-outside-transaction.md`, `08-payment-lock-shorter-than-checkout.md`, `09-duplicate-captured-payments.md`
- **Status:** Open — verified against code on 2026-12-23

## Code verification (2026-12-23)

- **Result: REAL.** In `OrdersClient.tsx`, `verifyPayment()` sets `paymentDoneRef.current = true` before the `/verify` call and never resets it in `catch`. `ondismiss` skips `cancelPendingPayment()` when `paymentDoneRef.current` is true, so a failed verify leaves the server lock and `created`/`authorized` row until lock expiry. `checkout.on("payment.failed", ...)` still calls `setPaying(false)` while the Checkout modal is open.
- Still to do: reset `paymentDoneRef` / trigger `/cancel-payment` on verify failure, keep `paying` true while Checkout is open, update comments/docs.

## Summary

Two related client-state problems around Razorpay Checkout lifecycle:

1. **`paymentDoneRef.current = true` is set before verify succeeds.** If `POST /verify` fails (e.g. `409 PAYMENT_FAILED`, `409 PAYMENT_NOT_APPLIED`, `502 RAZORPAY_ERROR`, network error), `paymentDoneRef` stays `true`. When Checkout later closes (`modal.ondismiss`), the code checks `if (!paymentDoneRef.current)` and skips `cancelPendingPayment(...)`. The server-side 5-minute lock and the `created`/`authorized` payment row are not cleaned up; the shopper cannot start a new attempt until the lock expires (and currently also hits ticket 01's duplicate receipt bug).
2. **`checkout.on("payment.failed", ...)` calls `setPaying(false)` while Checkout is still open.** That re-enables the page's Pay Now path before the checkout modal is actually dismissed. A second Pay Now click / overlapping checkout can start while the first checkout session is still alive, increasing lock/overlap/double-payment risk. `paying` should represent "a Checkout session is currently open or being verified", not just "the last payment.failed event fired".

Additionally, `verifyPayment`'s `finally { setPaying(false); }` runs after a failed verify while the checkout/ondismiss sequence may not yet have completed; cleanup relies entirely on `paymentDoneRef`. If verify fails, cleanup must still happen.

## Current behavior / root cause

### `verifyPayment` sets `paymentDoneRef` too early and never clears on failure

`OrdersClient.tsx` lines 331–353:

```ts
async function verifyPayment(response: RazorpaySuccessResponse) {
  paymentDoneRef.current = true;

  try {
    const { data } = await axios.post<VerifyPaymentResponse>(
      `/api/user/orders/${order.id}/verify`,
      { ...response fields... },
    );

    onChange(order.id, { paymentStatus: data.paymentStatus });
    toast.success(t("paymentSuccess"));
    window.setTimeout(() => window.location.reload(), 1200);
  } catch (err) {
    toast.error(getApiErrorMessage(err, t("paymentVerifyFailed")));
  } finally {
    setPaying(false);
  }
}
```

- `paymentDoneRef.current = true` is what suppresses `cancelPendingPayment` in `ondismiss` (line 396).
- On any verify error, `catch` only shows a toast; `paymentDoneRef.current` remains `true` permanently for that attempt.
- `finally` sets `paying` false. If Checkout was already closed by Razorpay when handler fired, `ondismiss` may run around the same time and see `paymentDoneRef.current === true`, skipping `/cancel-payment`.
- Server-side result on `409 PAYMENT_FAILED`: `applyFailedPayment` marks the payment row failed, order `payment_status` reset to pending/failed, but **order lock remains** until lock expiry or `/cancel-payment`. Other errors (network, 502) also leave the `created`/`authorized` row and lock.
- Note: if verify failed because of a transient network error *after* the server actually committed the capture, calling cancel-payment is safe: `cancel-payment` never modifies `captured` payments (it only fails `created`/`authorized` and clears the lock when no active rows remain). Still, verify retry / refresh should show paid state via webhook/page reload.

### `payment.failed` clears `paying` while Checkout is still open

`OrdersClient.tsx` lines 404–409:

```ts
const checkout = new Razorpay(options);
checkout.on("payment.failed", () => {
  setPaying(false);
  toast.error(t("paymentFailed"));
});
checkout.open();
```

- Razorpay Checkout keeps the modal open after `payment.failed` so the shopper can try another card/UPI method in the same session.
- Setting `paying = false` while that modal is open allows the page's Pay Now button/state to look idle. If the modal is dismissed without another failure/verify round, `ondismiss` still runs and calls `cancelPendingPayment` (because `paymentDoneRef=false`), so that path is okay; but the idle `paying` state during an open session can enable controls that should be blocked and is inconsistent with the server lock still active.
- If the shopper somehow triggers Pay Now while the old Checkout is still open (e.g. modal layering/back navigation/new click before overlay settles), `POST /pay` returns `409 PAYMENT_IN_PROGRESS`, showing a "try after N minutes" toast even though the shopper is in an active checkout. Worse, if the lock has expired due to ticket 08 timing, a second checkout can open and double payment becomes possible (ticket 09).

### Reproduction A — verify failure leaves lock

1. Open `/dashboard/orders` for an accepted unpaid order; click **Pay Now**.
2. Complete a payment that Razorpay reports as failed, or cause verify to return `409 PAYMENT_FAILED` (e.g. card fails after handler/verification path) or simulate network failure on `POST /verify` after checkout closes.
3. Verify error toast appears. Close Checkout (`ondismiss` runs).
4. Expected: `/cancel-payment` is called, lock cleared, shopper can retry immediately. Actual: `paymentDoneRef.current` is `true`, so `cancel-payment` is skipped; click Pay Now again → `409 PAYMENT_IN_PROGRESS` until 5-minute lock expires (and then duplicate receipt bug ticket 01).
5. Check DB: `orders.payment_lock_until` still in future and/or `payments` row still `created`/`authorized` (unless verify's `applyFailedPayment` ran).

### Reproduction B — payment.failed re-enables UI

1. Start Pay Now, enter a failing card/UPI in Razorpay Checkout.
2. `payment.failed` fires; toast shows "payment failed"; Checkout modal remains open for retry.
3. The page's `paying` state is now `false` while Checkout is still open; stale UI state permits another Pay action path / shows inconsistent state until modal closes.

## Expected behavior

1. **`paymentDoneRef` represents "the server confirmed this checkout is paid" (or at least "do not cleanup because capture is confirmed").**
   - It should be set to `true` only when `/verify` succeeds with `paymentStatus === "paid"` (or before verify only as a temporary in-flight guard that is explicitly reset on failure and accompanied by cleanup).
   - On verify failure, ensure the lock/pending payment is cleaned up: call `cancelPendingPayment(response.razorpay_order_id)` if Checkout has already dismissed/will not call ondismiss, or reset `paymentDoneRef = false` so the upcoming `ondismiss` performs cleanup. Best: track `checkoutClosedRef`/`dismissed` and always trigger cleanup on verify failure if checkout is not going to fire ondismiss; avoid double-calling is fine because `cancel-payment` is idempotent (`cleared: 0`).
   - Do not clear/override a confirmed paid state: success path remains as today (toast, reload).
   - If verify returns `409 PAYMENT_FAILED`, the server already marked the payment failed; cleanup call should still clear the lock (and order payment_status pending→failed as designed) so the shopper can retry immediately. If cleanup fails due to network, toast still shows; lock can fall back to expiry.
2. **`paying` stays `true` while Checkout is open.**
   - In `payment.failed`, show failure toast but **do not** `setPaying(false)`; keep it true until Checkout is dismissed (`ondismiss`) or verify finishes. Let `ondismiss` set `paying=false` and cancel pending payment as today (unless confirmed paid).
   - If Razorpay emits multiple `payment.failed` events in one session (retry within same modal), each shows toast; still one active session.
   - Ensure the Pay Now button/action is blocked while a Checkout session is open (`paying === true`).
3. **No duplicate `/cancel-payment` calls causing harm** (endpoint idempotent; sending specific `razorpayOrderId` ensures only that attempt is targeted).
4. **Page reload/refresh** while a checkout is open still relies on server lock expiration (tickets 01/08), not client state.
5. **Tests/manual verification** cover both failure paths without needing real money.

## Suggested implementation

### `verifyPayment`

- Consider adding a ref for whether checkout has been dismissed (`checkoutDismissedRef`) or simply always trigger cleanup on verify failure when the verify response indicates not paid. Since `cancelPendingPayment` is idempotent and safe for captured rows, calling it in catch after setting `paymentDoneRef.current = false` is acceptable, but avoid clearing a lock while a newer retry attempt exists — pass the specific `response.razorpay_order_id` (already parameterized) so only this attempt's row is failed. Note: `cancel-payment` clears `orders.payment_lock_until` when no active payments remain; if a newer attempt has an active row, count > 0, so lock stays.
- Possible pattern:

```ts
async function verifyPayment(response: RazorpaySuccessResponse) {
  paymentDoneRef.current = true; // suppress ondismiss cleanup while verify in flight

  try {
    const { data } = await axios.post<VerifyPaymentResponse>(...);

    if (data.paymentStatus !== "paid") {
      throw new Error("Payment was not confirmed");
    }

    // confirmed paid: keep paymentDoneRef true, show success, reload
    onChange(...);
    toast.success(...);
    setTimeout(reload, 1200);
  } catch (err) {
    // Verify did not confirm payment: allow cleanup.
    paymentDoneRef.current = false;
    toast.error(getApiErrorMessage(err, t("paymentVerifyFailed")));
    // If checkout already closed / no ondismiss will arrive, clean up now.
    // Safe if ondismiss also runs; endpoint is idempotent and scoped by order id.
    void cancelPendingPayment(response.razorpay_order_id);
  } finally {
    setPaying(false);
  }
}
```

  - Confirm `ondismiss` behavior with the above: if ondismiss fires *during* in-flight verify, it sees `paymentDoneRef.current === true` and skips cleanup; if verify then fails, catch resets false and calls `cancelPendingPayment` itself, covering that ordering. If verify succeeds, no cleanup, lock cleared by server capture state.
  - Be careful with success response where `paymentStatus` could be `failed`? Verify route returns 409 on failure, so success always `paid`, but checking is defensive.
  - Note: if `cancelPendingPayment` clears order payment_status `pending → failed`, the UI `onChange` only updates if `data.cleared > 0`; verify failure path may not patch local payment status; acceptable, but ensure retry Pay Now works. Optionally update local state on `cleared > 0` (already inside `cancelPendingPayment`).
  - `finally setPaying(false)` while Checkout might still be open on early server 409 (e.g., payment failed event fires handler while modal still open): if paymentDoneRef false and checkout still open, setting paying false could re-enable UI while modal open. Better coordinate: keep `paying` true if checkout hasn't been dismissed? Track `checkoutClosedRef` set in ondismiss, and only setPaying(false) in `finally` if checkout closed; otherwise let ondismiss do it. At minimum ensure `handlePay` cannot start another session while one is open. Admin can accept simple version if modal overlay blocks clicks, but robust approach is tracking open state.
- Alternative simpler design: one `checkoutOpenRef` + `paymentConfirmedRef`:
  - `handlePay`: set `checkoutOpenRef=true` before `checkout.open()`, `paying=true`.
  - `ondismiss`: `checkoutOpenRef=false; setPaying(false); if (!paymentConfirmedRef.current) { toast(dismissed); cancelPendingPayment(id); }`
  - `handler`: call verify; set `paymentConfirmedRef=true` only after success; on failure call `cancelPendingPayment` and if `!checkoutOpenRef` setPaying(false) (or set anyway if modal already gone).
  - `payment.failed`: toast only; don't set paying false.

### `handlePay` catch

- Reset `paymentDoneRef.current = false` and `checkoutOpenRef.current = false` on early failures (loadRazorpayCheckout / /pay errors before checkout opens) so next attempt starts clean.
- Ensure `setPaying(false)` in catch as today. If `/pay` returned a lock error because of a previous stuck attempt, still shows `PAYMENT_IN_PROGRESS`; once cleanup/ticket 01/08 fixed, retries work.

### Documentation

- Update `OrdersClient.tsx` comments around `paymentDoneRef` and `ondismiss` to explain that `paymentDoneRef` means confirmed paid, and cleanup occurs on failed verify.
- `README_PAYMENTS.md` section "5-minute payment window" mentions `ondismiss` calls `cancel-payment` unless payment handler already ran; refine wording if behavior becomes "unless payment confirmed" and note failed verify cleanup.

## Constraints

- Client component only; no DB/schema changes needed for this ticket.
- Do not break success flow: success toast then reload after 1.2s, order patched paid.
- Keep `cancel-payment` API contract unchanged (idempotent, scoped by optional `razorpayOrderId`).
- Coordinate with ticket 08: lock must outlive checkout so retries don't overlap; client cleanup should not be the only protection.
- Keep TypeScript/ESLint clean; no unused refs.

## Acceptance criteria

- [ ] On verify failure (`409 PAYMENT_FAILED`, `409 PAYMENT_NOT_APPLIED`, 502, network error), `paymentDoneRef` does not block cleanup: `/cancel-payment` is called for that `razorpayOrderId` (either via ondismiss or from catch), and lock is cleared when no active payment remains.
- [ ] After a failed verify and checkout closure, shopper can click Pay Now again without waiting 5 minutes (assuming ticket 01 allows new Razorpay order creation).
- [ ] If verify succeeds, `/cancel-payment` is **not** called and success flow (toast, paid patch, reload) works unchanged.
- [ ] If ondismiss runs while verify is in-flight and verify later fails, cleanup still runs (no missed cleanup race).
- [ ] `payment.failed` shows toast but keeps `paying=true` / blocks new Pay Now until Checkout closes or verify completes; no overlapping Pay action can start from page state during open checkout.
- [ ] Closing checkout manually before any payment still calls `/cancel-payment` and resets `paying=false` as before.
- [ ] Double cleanup calls are harmless (idempotent endpoint) and scoped to the attempt's `razorpayOrderId`.
- [ ] `handlePay` early errors reset refs so a subsequent attempt works.
- [ ] Comments/docs updated.

## Test plan

1. **Verify 409 PAYMENT_FAILED:** mock `/verify` to return `409 PAYMENT_FAILED`; trigger handler; close checkout (ondismiss). Assert `/cancel-payment` called with attempt's Razorpay order id, `paying` becomes false after dismiss, next Pay Now is enabled and calls `/pay`. Check DB lock cleared, old payment failed.
2. **Network/502 verify error:** mock `/verify` reject; close checkout; assert cleanup called; no stuck lock.
3. **Ondismiss during verify then verify fails:** make `/verify` delayed; fire handler then dismiss; reject verify; assert cleanup eventually called once (or idempotently twice) with correct order id.
4. **Verify success:** assert `/cancel-payment` not called; `paymentConfirmedRef` true; paid state updated and reload scheduled.
5. **payment.failed event:** trigger `checkout.on("payment.failed")`; assert failure toast shown, `paying` still true, Pay Now path blocked while modal open; then dismiss → cleanup called and paying false.
6. **Manual dismiss before payment:** click Pay Now, close modal; assert `cancel-payment` called, toast dismissed shown, paying false.
7. **Early `/pay` error:** mock `/pay` 502; assert paying false and next click can try again.
8. **Regression:** normal successful UPI/card test mode checkout completes verify and reloads dashboard paid.

## Out of scope

- Server-side lock duration vs Razorpay timeout → ticket 08.
- Server-side transaction/API timeout and pay idempotency → tickets 01/04.
- Duplicate captured payment handling if two checkouts do complete → ticket 09.

## Questions for admin

> Write your answer directly after each `Answer:` line. If left blank, the implementer should use the recommended option.

1. On verify failure, should the client immediately call `/cancel-payment` from the verify `catch` (recommended: yes, scoped to the attempt id; safe/idempotent), or only reset `paymentDoneRef` and rely on `ondismiss`? (Immediate call covers cases where Razorpay already closed the modal and `ondismiss` fired during verify.)
   **Answer:**

2. When `payment.failed` fires inside Checkout, Razorpay lets the shopper retry within the same modal. Should `paying` stay true until the modal closes (recommended), or do you want the page Pay Now button re-enabled immediately? (Recommended: keep true to prevent overlapping sessions.)
   **Answer:**

3. If verify fails due to a transient network error while server-side capture actually succeeded, should the UI show a generic failure toast and let the webhook/page refresh settle it (recommended current behavior), or immediately poll/retry verify before showing error? (Recommended: keep simple error + cleanup; next page load shows paid; optionally schedule one retry if desired.)
   **Answer:**
