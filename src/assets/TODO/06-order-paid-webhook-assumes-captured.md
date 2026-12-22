# 06 — `order.paid` webhook is treated as captured without checking payment status

- **Priority:** Medium
- **Area:** Razorpay webhooks / payment state
- **Affected files:**
  - `src/app/api/public/webhooks/razorpay/route.ts` (types lines 15–32; switch lines 107–143)
  - `src/utils/Payment/paymentState.util.ts` (`applyCapturedPayment`, lines 42–188; supports `source: "webhook"`)
  - Related docs: `src/assets/docs/Project_Based/README_RAZORPAY_WEBHOOKS.md`, `README_PAYMENTS.md`
- **Related tickets:** `02-refunded-closed-order-capture-guard.md`, `10-webhook-currency-check-skipped.md`, `12-duplicate-invoice-jobs-race.md`
- **Status:** Open

## Summary

The webhook route handles `payment.captured` and `order.paid` identically:

```ts
case "payment.captured":
case "order.paid": {
  ...
  const result = await applyCapturedPayment(pool, {
    ...
    rawResponse: payment,
    source: "webhook",
  });
```

It never checks `payment.status` (the `WebhookPayment` type does not even include `status`). `applyCapturedPayment` then unconditionally sets `payments.status = 'captured'` and `orders.payment_status = 'paid'`, sets `paid_at`, writes `PAYMENT_CAPTURED` audit, and the route queues an invoice.

`order.paid` is an order-level event. Its `payment.entity.status` must be checked: with manual capture / event ordering, the payment in the payload can be `authorized` (not yet captured), or otherwise not actually `captured`. Recording it as captured locally can mark an order paid and issue an invoice before the money is captured; if the authorization is later voided/expired or auto-refunded by Razorpay, local state says paid while no money was collected. Even for `order.paid` with `payment.status = 'captured'`, an explicit status check is needed as a safety boundary.

## Current behavior / root cause

### Webhook payload type omits status

`route.ts` lines 15–24:

```ts
type WebhookPayment = {
  id?: string;
  order_id?: string | null;
  amount?: number;
  currency?: string;
  method?: string | null;
  error_code?: string | null;
  error_description?: string | null;
  created_at?: number;
};
```

No `status` field, so the handler cannot distinguish `authorized` from `captured`.

### Both events share the captured branch

`route.ts` lines 107–126:

- `payment.captured` and `order.paid` fall into the same `case`.
- It only validates `payment.id` and `payment.order_id`.
- It passes `amountPaise: Number(payment.amount ?? 0)`, `currency: payment.currency ?? null`, and `rawResponse: payment` into `applyCapturedPayment`.
- `applyCapturedPayment` does not inspect `rawResponse` or status; it writes `captured`/`paid`.
- Then lines 132–142 queue an invoice job whenever `result.orderPaymentStatus === "paid"`.

### Why `order.paid` can be non-captured

Razorpay's Orders API events include `order.paid` as an order-level event alongside `payment.captured`. When payment capture is manual (or due to event ordering/delivery), the payment entity in the order event may still be `authorized`. `order.paid` alone is not proof that `payment.status === "captured"`; `payment.captured` (or a fresh Razorpay fetch/verify) is. Confirm with the account's Razorpay capture settings; the code should be safe for both auto-capture and manual capture.

### Reproduction

1. Enable manual capture (or craft/send a valid signed `order.paid` webhook payload whose `payload.payment.entity.status` is `"authorized"`, with matching amount/currency and a `payments` row still `created`/`authorized`).
2. Deliver the webhook to `POST /api/public/webhooks/razorpay`.
3. Actual: route returns 200, `applyCapturedPayment` marks `payments.status = 'captured'`, `orders.payment_status = 'paid'`, sets `paid_at`, logs `PAYMENT_CAPTURED`, and queues an invoice job — even though Razorpay payment status is `authorized`.
4. Expected: do not mark captured/paid from a non-captured payment entity; wait for captured confirmation.

## Expected behavior

1. **Never mark captured from a non-captured payment entity.**
   - Add `status?: string` to `WebhookPayment`.
   - For `payment.captured`: process as captured only when the payment entity confirms `status === "captured"` (if `status` is missing on a `payment.captured` event, either reject/log or fetch the payment from Razorpay to confirm — see question; recommended: require status if present, and for safety treat missing/non-captured as not applied unless verified).
   - For `order.paid`: require `payment.status === "captured"` before calling `applyCapturedPayment`. If the payment entity is `authorized`, `created`, `failed`, or missing status, **do not** call `applyCapturedPayment`; log a clear warning with event name, gateway order/payment id, and payment status; return `200 { ok: true }`; do not queue an invoice.
   - Alternative for `order.paid` with `authorized`: fetch `GET /payments/:id` from Razorpay (with timeout, see ticket 04) to read current status. If still `authorized`, do not claim captured; optionally capture using the same logic as verify if admin wants webhook to capture, otherwise let browser verify / `payment.captured` handle it. Recommended default: **do not** call capture from this webhook; ignore/log non-captured `order.paid` and rely on `payment.captured` + verify, which already captures authorized payments.

2. **Keep webhook retry semantics.**
   - A valid signed event that is deliberately ignored because its payment is not captured should return `200` so Razorpay stops retrying. It is not a server/DB failure.
   - Database/helper errors still return `500` so Razorpay retries.
   - Do not queue an invoice job for ignored events.

3. **Defense inside `applyCapturedPayment` / callers.**
   - `applyCapturedPayment` already trusts its caller for capture status. Consider adding optional `gatewayStatus` or validating `rawResponse`? At minimum, callers (`verify` confirms status before calling; webhook must check). Ticket 02's state guards (refunded/closed order) and ticket 10's currency validation still apply.
   - If payment entity has `status === "failed"` in an `order.paid` payload (should not happen, but defensive), ignore and log; do not mark captured.

4. **Documentation.**
   - Update `README_RAZORPAY_WEBHOOKS.md` to state `order.paid` is applied only when the payment entity is confirmed `captured`, and describe ignored/non-captured behavior.
   - Update route JSDoc workflow steps 6/7 to mention the status check and ignored event logging.

## Suggested implementation

### Webhook route

- Extend `WebhookPayment`:

```ts
status?: string;
```

- Split or branch inside the captured case:

```ts
case "payment.captured":
case "order.paid": {
  if (!payment?.id || !payment.order_id) {
    console.warn(...);
    break;
  }

  if (payment.status !== "captured") {
    console.warn(
      `[RAZORPAY WEBHOOK] Ignored ${event.event} for payment ${payment.id} because payment status is ${payment.status ?? "missing"}`,
    );
    break;
  }

  const result = await applyCapturedPayment(...);
  // existing handled/not-handled/invoice logic
}
```

- If admin chooses a stricter rule for `payment.captured` missing status (e.g., verify via Razorpay GET instead of trusting event name), implement that branch separately and log clearly.
- Make sure `payment.status` is present in `WebhookPayment`; TypeScript will allow reading it.
- Consider logging `result.handled` vs ignored status separately so the warning says whether the helper rejected due to state/amount/currency (tickets 02/10).

### Optional helper guard

- If multiple webhook event handlers later call `applyCapturedPayment`, consider passing the gateway payment status into `ApplyCapturedInput` (e.g. `gatewayStatus?: string`) and rejecting in `applyCapturedPayment` unless `gatewayStatus === "captured"`. Keep verify passing `verifiedPayment.status` (already `"captured"` when called).

## Constraints

- Follow `README_RAZORPAY_WEBHOOKS.md` (valid event always 200; invalid signature/JSON 400; DB/handler failure 500; duplicates idempotent) and `README_PAYMENTS.md`.
- Use `query()`, never `execute()`.
- Do not add a Razorpay network call inside a DB transaction; if fetching payment for confirmation, do it outside `applyCapturedPayment` and apply a timeout (ticket 04).
- Do not alter refund-event ignoring behavior.
- Keep webhook no-store responses and signature verification intact.

## Acceptance criteria

- [ ] Signed `order.paid` webhook with `payload.payment.entity.status = "authorized"` does **not** mark payment captured or order paid, does not write `PAYMENT_CAPTURED`, does not queue an invoice, returns `200`, and logs a warning.
- [ ] Same for `order.paid` with missing/unknown/failed/created payment status.
- [ ] Signed `order.paid` webhook with `payload.payment.entity.status = "captured"` and valid amount/currency still marks the order paid normally and queues one invoice job (coordinated with ticket 12).
- [ ] `payment.captured` webhook with captured payment still processes normally; non-captured/missing-status payload does not silently mark paid (or is confirmed via Razorpay per agreed option).
- [ ] Ignored non-captured event does not leave an extra active payment/job/audit row; repeated delivery remains harmless.
- [ ] Invalid signature/JSON still 400; DB/helper failure still 500.
- [ ] Docs/JSDoc updated for `order.paid` behavior.

## Test plan

1. **Authorized order.paid:** seed accepted order + `payments` row `created` with matching `gateway_order_id`; send signed `order.paid` payload where `payment.status = "authorized"`, amount/currency match. Assert HTTP 200, payment still `created`, order still unpaid, no `PAYMENT_CAPTURED` audit, no invoice job, warning logged.
2. **Captured order.paid:** same seed with payment status `captured`; send signed event. Assert payment `captured`, order `paid`, one `PAYMENT_CAPTURED` audit, one active invoice job, HTTP 200.
3. **Missing status:** omit `payment.status` in both events; assert not applied as captured (or Razorpay confirmation path if chosen), HTTP 200, warning logged.
4. **payment.captured regression:** captured status → normal paid flow.
5. **Combined with ticket 02:** authorized `order.paid` on refunded order → still ignored, no state changes.
6. **Idempotency:** repeat captured `order.paid` twice → second returns 200, no second audit, no extra order change.

## Out of scope

- Refunded/closed order state guards → ticket 02.
- Currency validation when currency is absent → ticket 10.
- Duplicate invoice job creation race → ticket 12.
- Actual Razorpay capture implementation (verify already does `POST /payments/:id/capture`) — reuse only if admin explicitly wants webhook-side capture.

## Questions for admin

> Write your answer directly after each `Answer:` line. If left blank, the implementer should use the recommended option.

1. If `order.paid` arrives with payment status `authorized`, should the webhook:
   - (a) ignore/log and return 200, leaving confirmation to `payment.captured` or browser `verify` (recommended: no extra Razorpay call in webhook; verify will capture when shopper returns), or
   - (b) fetch the payment from Razorpay and, if still `authorized`, capture it server-side so the order is paid even if the shopper closes the tab, or
   - (c) fetch payment status only and ignore if still `authorized`?
   **Answer:**

2. For `payment.captured` events, is `payment.status` always present in Razorpay payloads on this account? Should missing status be treated as ignored (safe default) or trigger a Razorpay GET confirmation? (Recommended: ignore/log if status is missing or not `captured`, consistent with `order.paid`.)
   **Answer:**

3. If an `order.paid` webhook is ignored because payment is still `authorized`, is the configured webhook subscribed to `payment.captured` as well? (Confirm both `payment.captured` and `order.paid` are enabled in Razorpay dashboard so captured confirmation is not missed; recommended: yes, subscribe to both, or ensure verify is always the fallback.)
   **Answer:**
