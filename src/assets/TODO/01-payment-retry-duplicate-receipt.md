# 01 — Payment retry fails at Razorpay because `receipt` is reused

- **Priority:** High
- **Area:** Payments / Razorpay order creation
- **Affected files:**
  - `src/app/api/user/orders/[orderId]/pay/route.ts` (`POST`, Razorpay call around line 222–234, `receipt` at line 227)
  - `src/utils/Payment/razorpay.util.ts` (`razorpayRequest`)
- **Related tickets:** `04-razorpay-order-creation-outside-transaction.md`
- **Status:** Open — verified against code on 2026-12-23

## Code verification (2026-12-23)

- **Result: REAL.** `src/app/api/user/orders/[orderId]/pay/route.ts` still sends `receipt: order.order_number` on every call. The order number is generated once in `src/app/api/user/orders/route.ts` (`generateULID({ prefix: "ORD", monotonic: true })`), so every retry sends the same receipt. Razorpay docs confirm `receipt` must be unique and a second create with the same value returns `400 Duplicate request`.
- Already working: the 5-minute lock, the one-open-checkout rule (`409 PAYMENT_IN_PROGRESS`), marking old `created`/`authorized` rows `failed`, and the `order_status === "accepted"` check are already in the pay route. That part is fine and does not fix the duplicate receipt.
- Still to do: generate the local `paymentId` before the Razorpay call, use it as the unique receipt (max 40 ASCII chars), add `paymentId` to notes, and update JSDoc / `README_PAYMENTS.md`.

## Summary

Every call to `POST /api/user/orders/[orderId]/pay` sends:

```ts
receipt: order.order_number,
```

to Razorpay `POST /orders`. Razorpay treats `receipt` as a unique idempotency key (max 40 ASCII characters). Because `orders.order_number` never changes for an order, the first attempt succeeds but every later attempt fails with Razorpay `400`:

> Duplicate request. This request has already been processed.

`pay/route.ts` catches `RazorpayApiError` and returns `502 RAZORPAY_ERROR`. After a failed attempt, a dismissed checkout, a `cancel-payment`, or an expired 5-minute lock, the shopper can never create a new Razorpay order for that order again.

Razorpay docs: <https://razorpay.com/docs/api/orders/create> — `receipt` is optional, max 40 characters, must be unique, and officially says to use a unique value on every order or fetch/reuse the existing order for that receipt.

## Current behavior / root cause

1. `pay/route.ts` locks the order row with `SELECT ... FOR UPDATE` (lines 140–151).
2. It validates `payment_status`, `order_status`, and the payment lock (lines 159–193).
3. It marks previous `created`/`authorized` payment rows `failed` (lines 197–206).
4. It calls Razorpay `POST /orders` with `receipt: order.order_number` (lines 222–234).
5. It sets the 5-minute lock and inserts a new `payments` row only **after** Razorpay returns (lines 249–271).

`order_number` is generated in `src/app/api/user/orders/route.ts` around line 249 with:

```ts
const orderNumber = generateULID({ prefix: "ORD", monotonic: true });
```

That is a single stable value per order (about 30 characters: `ORD_<ULID>`). The route never varies the receipt per payment attempt.

### Reproduction

1. Create an order, get it accepted, and open `/dashboard/orders`.
2. Click **Pay Now**. Razorpay order #1 is created with `receipt = ORD_...`.
3. Let the checkout fail / close it / let the 5-minute lock expire.
4. Click **Pay Now** again.
5. Expected: a fresh checkout opens. Actual: `POST /orders` gets Razorpay `400 Duplicate request`, route answers `502 RAZORPAY_ERROR`, and the shopper can never pay this order again.

## Expected behavior

- Every new payment attempt creates a new Razorpay order successfully, with a unique receipt per attempt.
- The receipt must remain:
  - unique across all Razorpay orders on the account,
  - at most 40 characters,
  - ASCII only (safe characters: letters, digits, `_`, `-`).
- The new Razorpay order id is still stored on the new `payments` row in `gateway_order_id`, so verify and webhooks continue matching by `gateway_order_id`.
- Existing notes keep `orderId`, `orderNumber`, `userId`, and should also carry the local `paymentId` so an attempt can be reconciled even if the DB write after Razorpay creation fails (see ticket 04).
- A failed attempt must not block future attempts (subject to normal lock rules and order state).

## Suggested implementation

### Recommended approach: one new Razorpay order + unique receipt per attempt

- Generate the local `paymentId` **before** the Razorpay API call. `generateULID("pay")` produces `pay_<26-char ULID>` (30 chars, ASCII, unique, fits the 40-char receipt limit).
- Use a per-attempt receipt derived from the attempt id, for example:
  - `receipt: paymentId` (simplest, 30 chars), or
  - `receipt: order.order_number.slice(0, ...) + "-" + shortSuffix` if a human-readable receipt tied to the order number is preferred, **checking the total length <= 40**.
- Add `paymentId` to Razorpay `notes` alongside `orderId`, `orderNumber`, `userId`.
- Keep `order.order_number` in `notes.orderNumber` and in the UI; the receipt does not need to equal the order number.
- Generate the payment id once per attempt; do not regenerate it inside retries of the same attempt.

### Alternative mentioned by Razorpay docs (only if admin prefers it)

Razorpay allows multiple payment attempts against the **same** Razorpay order id. If the admin wants retries to reuse the same Razorpay order, the code would need to persist the existing `gateway_order_id` and fetch/reuse it on retry. Be careful: an old checkout session pointed at that order could still be open after the 5-minute lock expires (see ticket 08), so reusing an old order can itself allow overlapping checkouts. The recommended default is a new Razorpay order per attempt with a new receipt.

### Coordination with ticket 04

Ticket 04 moves the Razorpay HTTP call out of the DB transaction using two short transactions (reserve attempt → external call → finalize attempt). The unique receipt / `paymentId` should be generated in the reservation step and reused when calling Razorpay. Do not undo ticket 04's reservation while implementing this ticket.

## Constraints

- Follow `src/assets/docs/Project_Based/README_PAYMENTS.md` and its flow documentation; update the route JSDoc/steps that currently say `receipt = order_number` (around line 91 of `pay/route.ts`) and update `README_PAYMENTS.md` if behavior changes.
- All DB access uses `query()`, never `execute()` (TiDB rule).
- Keep the existing Next.js 16 async `context.params` handling intact.
- Do not change the success response shape (`InitiatePaymentResponse`) unless adding optional metadata is required.
- Receipt: do not use emojis/non-ASCII, do not exceed 40 characters.

## Acceptance criteria

- [ ] First Pay Now attempt creates a Razorpay order with `receipt` <= 40 chars and ASCII.
- [ ] Retry after a closed checkout / failed payment / expired lock creates a **new** Razorpay order with a different receipt and returns `200` with a new `paymentId` and `razorpayOrderId`.
- [ ] Retry after `cancel-payment` works and the old `created`/`authorized` row is marked `failed` as today.
- [ ] Retry after a `payment.failed` webhook/verify works.
- [ ] Razorpay notes include the local `paymentId` (plus existing `orderId`, `orderNumber`, `userId`).
- [ ] `razorpayRequest` still rejects mismatched id/amount/currency and route still returns `502 RAZORPAY_ERROR` for genuine Razorpay failures (but not for duplicate receipt on retry).
- [ ] Route JSDoc and `README_PAYMENTS.md` no longer claim receipt = `order_number` (or explain the unique per-attempt receipt).

## Test plan

1. **Happy path:** accepted unpaid order → Pay Now → `payments` row created with new `gateway_order_id`, Razorpay order has unique receipt.
2. **Retry after timeout/expiry:** create attempt #1, close checkout or wait past lock → attempt #2 returns 200 with a different Razorpay order id; DB has old row `failed`, new row `created`.
3. **Retry after failure event:** send signed `payment.failed` webhook or verify failure → retry succeeds.
4. **Retry after cancel-payment:** dismiss checkout → `cancel-payment` clears lock and marks attempt failed → immediate Pay Now succeeds (no `502 RAZORPAY_ERROR`).
5. **Receipt constraints:** assert generated receipt length <= 40, ASCII only, and differs between two attempts for the same order (can check with a temporary mocked `razorpayRequest` / Razorpay test mode).
6. **Regression:** verify and webhook still match the new payment row by the new `gateway_order_id`.

## Out of scope

- Moving the Razorpay API call out of the DB transaction, timeout handling and orphan reconciliation → ticket 04.
- Lock duration vs checkout timeout → ticket 08.
- Old checkout still being open after a new payment starts → tickets 08 and 09.

## Questions for admin

> Write your answer directly after each `Answer:` line. If left blank, the implementer should use the recommended option.

1. Should every retry create a **new** Razorpay order with a new unique receipt (recommended), or should retries reuse the same Razorpay order id where possible?
   **Answer:** The answer is pretty simple. Whenever the user clicks on the pay button, a new razor pay entry should be created and when the payment is done that same entry will be marked as paid. And the order thing also has that log thing. So if a request has generated reserve payment order has been created under five minutes it will show to the other user in the other tab that the payment is in progress or we are checking the progress. So check after five minutes. So I think the problem is already solved, I guess. There is nothing to solve, but I don't know why you have created this ticket. But yeah, my answer is that only one single Razor Pay payment checkout should be open. That is why I have added that lock to check. So if there is another Razor Pay payment going on and the timeout is 5 minutes, so under that 5 minutes, if someone opens that same account in another account and tries to make the payment, then it will not let it because the five minutes have not passed and it will show that currently checking payment.

2. Is `receipt = paymentId` (`pay_<ULID>`, 30 chars) acceptable for Razorpay dashboard/reconciliation, or do you want a specific receipt format tied to `order_number`?
   **Answer:** I guess yes, but I will leave this for your own thing. Just do what you think you are right you think is right at this point, at this second question.

3. Any reporting/accounting expectation that the Razorpay receipt must show the order number? (If yes, we can use a short prefix of `order_number` + attempt suffix, still <= 40 chars.)
   **Answer:** no
