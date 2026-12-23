# 10 — Webhook capture skips currency validation when currency is absent

- **Priority:** Low
- **Area:** Razorpay webhooks / payment validation
- **Affected files:**
  - `src/app/api/public/webhooks/razorpay/route.ts` (`currency: payment.currency ?? null` at line 121; `WebhookPayment` type lines 15–24)
  - `src/utils/Payment/paymentState.util.ts` (`ApplyCapturedInput.currency?: string | null` line 22; currency check line 95 `if (input.currency && input.currency !== row.currency)`)
  - `src/app/api/user/orders/[orderId]/verify/route.ts` (explicit currency check lines 260–266 — reference for correct strictness)
- **Related tickets:** `06-order-paid-webhook-assumes-captured.md`, `02-refunded-closed-order-capture-guard.md`, `09-duplicate-captured-payments.md`
- **Status:** Open — verified against code on 2026-12-23

## Code verification (2026-12-23)

- **Result: REAL (defensive gap).** `applyCapturedPayment()` checks currency only with `if (input.currency && input.currency !== row.currency)`, so a missing/null/empty currency skips the check. The webhook passes `currency: payment.currency ?? null`. Real Razorpay payloads normally include currency, but a missing value is not rejected.
- Still to do: reject missing/empty/mismatched currency in the helper and guard in the webhook, update docs.

## Summary

`applyCapturedPayment()` validates currency only when `input.currency` is truthy:

```ts
if (input.currency && input.currency !== row.currency) {
  // reject mismatch
}
```

The Razorpay webhook passes `currency: payment.currency ?? null`. Therefore, if a webhook payment entity has **no currency** (missing/undefined/null/empty string), the currency check is skipped entirely. A payment event with a missing currency and an amount numerically equal to the expected paise (e.g. a wrong-currency payment with coincidentally matching amount, or a malformed/partial payload) can mark the order paid.

The browser verify route is strict (it fetches Razorpay payment, compares `verifiedPayment.currency !== payment.currency`, and rejects `409 PAYMENT_CURRENCY_MISMATCH`), and order creation always uses `INR`. The webhook path should enforce the same strictness.

## Current behavior / root cause

`paymentState.util.ts`:

```ts
export type ApplyCapturedInput = {
  gatewayOrderId: string;
  gatewayPaymentId: string;
  amountPaise: number;
  currency?: string | null; // optional, allows omitted/empty
  ...
};

// lines 95–106
if (input.currency && input.currency !== row.currency) {
  await conn.rollback();
  console.error(...);
  return { handled: false, changed: false, ... };
}
```

`webhooks/razorpay/route.ts`:

```ts
const result = await applyCapturedPayment(pool, {
  gatewayOrderId: payment.order_id,
  gatewayPaymentId: payment.id,
  amountPaise: Number(payment.amount ?? 0),
  currency: payment.currency ?? null,
  ...
});
```

- Missing currency ⇒ `null` ⇒ falsy ⇒ no currency validation.
- Amount validation still applies (`amountPaise !== expectedPaise`), so a missing amount (0) fails unless expected 0 (order amount minimum 100 paise enforced in `/pay`, but defensive code shouldn't rely on that).
- `row.currency` is stored (`payments.currency`, default/created as `INR`), so there is always an expected currency to compare.

### Reproduction

1. Create an accepted order + `payments` row `created`, amount = e.g. `100.00` (10000 paise), currency `INR`.
2. Send a signed Razorpay webhook payload (`payment.captured` or `order.paid`) with:
   - `payload.payment.entity.amount = 10000`,
   - `payload.payment.entity.currency` omitted (or `null`/`""`),
   - matching `order_id` / payment `id`.
3. Actual: `applyCapturedPayment` accepts it (currency condition false) and marks payment captured/order paid + queues invoice.
4. Expected: capture is rejected/ignored because currency is missing and cannot be verified against the stored `INR` expectation.

(Even though genuine Razorpay payloads normally include currency, this is a validation gap and a defensive-correctness issue; webhook payload fields can be absent in malformed events or future payload variants.)

## Expected behavior

1. **Currency is mandatory for capture validation.**
   - `applyCapturedPayment` rejects (returns `handled: false`, `changed: false`, logs error, rolls back) when `input.currency` is missing, `null`, empty/whitespace, or does not exactly equal `row.currency` (assuming stored currency is required; if row.currency empty, treat as invalid/unverifiable).
   - Normalize/trim? Currency codes are uppercase ISO (`INR`); compare exact or normalized consistently. Both verify and stored values use `"INR"`; keep exact case strict or define normalization (recommend `trim()` + exact compare; if input lowercase `inr` maybe mismatch — Razorpay sends uppercase).
2. **Webhook validates/requires currency before applying.**
   - Require `payment.currency` to be a non-empty string for capture events (`payment.captured` / `order.paid`); if missing/invalid, log warning and skip (`return 200 { ok: true }`, no apply, no invoice, like ignored event). Do not pass `null` silently.
   - Optionally validate amount is a finite positive integer before calling helper (`Number.isInteger(amountPaise) && amountPaise > 0`) so missing/NaN/0 fails clearly; helper still enforces exact expected amount.
3. **Verify path unaffected:** it already passes `verifiedPayment.currency` (required by Razorpay payment object) and helper will now reject if somehow missing rather than skip.
4. **Type clarity:** make `ApplyCapturedInput.currency` required (`string`) if all callers can supply it, or keep optional type for compatibility but treat missing as invalid inside helper. Document the strict rule in JSDoc.
5. **Webhook retry semantics unchanged:** valid signature but ignored due to missing/invalid currency returns 200 (not 500), so Razorpay stops retrying; DB/helper failures still 500. If the event is real Razorpay payload, currency should be present; if absent due to malformed test payload, ignoring/logging is safe.
6. **Docs/JSDoc updated** (`README_RAZORPAY_WEBHOOKS.md` checks/rules mention amount **and currency** required; `applyCapturedPayment` doc mentions required currency).

## Suggested implementation

### `paymentState.util.ts`

- Change currency check to reject missing/empty:

```ts
const expectedCurrency = row.currency?.trim();
const receivedCurrency = input.currency?.trim();

if (
  !expectedCurrency ||
  !receivedCurrency ||
  receivedCurrency !== expectedCurrency
) {
  await conn.rollback();
  console.error(
    `[PAYMENT - CAPTURE] Currency ${receivedCurrency ? `mismatch` : `missing`} for ${row.order_number}: expected ${expectedCurrency ?? "<none>"}, got ${receivedCurrency ?? "<none>"} (${input.source})`,
  );
  return {
    handled: false,
    changed: false,
    orderId: row.order_id,
    orderPaymentStatus: row.order_payment_status,
  };
}
```

- Decide whether `handled` remains `false` as mismatch currently returns `false` (`handled:false` on amount/currency mismatch at lines 78–106). Keep consistent; webhook logs "not applied".
- Consider making `currency` required in `ApplyCapturedInput` once verify/webhook both always pass a string; if keeping optional, guard missing as above. Also check any other callers via grep before changing type.

### `webhooks/razorpay/route.ts`

- In `WebhookPayment`, `currency?: string` already optional.
- Before calling `applyCapturedPayment`:

```ts
if (
  typeof payment.currency !== "string" ||
  !payment.currency.trim()
) {
  console.warn(
    `[RAZORPAY WEBHOOK] Ignored ${event.event} for payment ${payment.id}: missing currency`,
  );
  break;
}
```

- Optionally also require finite positive amount (helper already checks against expected; missing amount -> 0 -> mismatch, but explicit guard gives clearer log):
  - Decide if `payment.amount` missing should produce `0` then mismatch log or explicit warning. Recommended explicit: `const amountPaise = Number(payment.amount); if (!Number.isInteger(amountPaise) || amountPaise <= 0) { warn; break; }` while retaining helper exact match check.
- Pass `currency: payment.currency.trim()` (or raw; exact match).
- Coordinate with ticket 06 status check inside same case.

### Docs

- `README_RAZORPAY_WEBHOOKS.md` line 10–14: "check amount and currency" → note both must be present and exactly match stored payment; missing currency is ignored/logged.
- Route JSDoc workflow step 6: mention required currency/amount.
- `applyCapturedPayment` JSDoc: states failure on missing/mismatched amount or currency.

## Constraints

- Use `query()`, never `execute()`.
- Do not change normal INR capture behavior or verify's existing `409 PAYMENT_CURRENCY_MISMATCH` path.
- Keep webhook valid-event 200 rule (ignore + log missing currency) and invalid signature/JSON 400; DB failure 500.
- Coordinate edits with ticket 06 (both modify same webhook case) and ticket 02 (same helper) to avoid conflicts.

## Acceptance criteria

- [ ] `applyCapturedPayment` rejects missing, `null`, empty/whitespace, and mismatched currency with rollback, no DB updates, no audit, and logs clear error.
- [ ] Webhook with missing/empty `payment.currency` does not mark payment captured/order paid, does not queue invoice, returns 200, logs warning.
- [ ] Webhook with mismatched currency (e.g. `USD` for stored `INR`) same: no DB change, 200 logged, no invoice.
- [ ] Webhook with valid `currency: "INR"`, amount matching, captured status still marks paid and queues invoice normally.
- [ ] Verify with legitimate INR payment still passes; if helper receives missing currency from any future caller, it rejects rather than skipping comparison.
- [ ] Amount validation still works (missing/wrong amount rejected).
- [ ] Docs/JSDoc updated.

## Test plan

1. **Missing currency webhook:** seed order/payment INR 100.00; signed `payment.captured` with amount 10000, currency omitted → 200, payment still `created`, order unpaid, no audit, no invoice job, warning logged.
2. **Null/empty currency:** same with `currency: null` and `currency: "   "` → rejected/ignored.
3. **Wrong currency:** `currency: "USD"`, amount 10000 → rejected/ignored, no DB changes.
4. **Correct currency regression:** `currency: "INR"`, amount 10000 → captured/paid, invoice queued once.
5. **Direct helper test:** call `applyCapturedPayment` with currency `null`, `undefined`, `""`, `"USD"` → each returns handled:false, unchanged rows.
6. **Verify regression:** normal verify flow with INR succeeds; explicit verify currency mismatch still returns `409 PAYMENT_CURRENCY_MISMATCH`.
7. **Combined with ticket 06:** `order.paid` with `status: "authorized"` + valid currency still ignored; captured + valid currency succeeds.

## Out of scope

- Payment status validation on `order.paid` → ticket 06.
- Refund/closed state guards → ticket 02.
- Duplicate captured payment handling → ticket 09.

## Questions for admin

> Write your answer directly after each `Answer:` line. If left blank, the implementer should use the recommended option.

1. For a signed webhook with missing/invalid currency, should the route return `200 { ok: true }` and log/ignore (recommended, consistent with other ignored valid events), or return `400`/`422`? (Recommended: 200 ignore, because valid signature event and to avoid retry storms; it should not happen with real Razorpay payloads.)
   **Answer:**

2. Should we make `ApplyCapturedInput.currency` a required `string` TypeScript field (strict at compile time) or keep optional and reject at runtime? (Recommended: make it required if all callers pass validated currency; runtime guard still kept.)
   **Answer:**
