# Razorpay webhooks

`POST /api/public/webhooks/razorpay` is the public Razorpay webhook route. It is
an independent second check beside the browser verify call: whichever marks the
order paid first, the other is idempotent through the shared payment-state
helpers.

## Events handled

- `payment.captured` and `order.paid` — require `id`, `order_id`, a non-empty
  `currency` and a positive integer `amount`; an event without them is logged
  and ignored (`200`, no writes). Match the stored payment by Razorpay order id,
  check the state guard and exact amount/currency, mark `payments.captured` and
  `orders.payment_status = 'paid'`, mark any reserved coupon redemption on the
  order `redeemed` in the same transaction (reason "Payment captured by
  webhook"), then call idempotent
  `queueOrderInvoiceJob()` so the invoice job exists even when the webhook wins
  the race with the browser verify call. A refunded payment/order or an unpaid
  order that is not `accepted` is ignored: no row changes, no audit row, no
  invoice job, warning logged, and the route still answers `200`. An already-paid
  order (at any later order status) remains idempotent. A second captured
  payment for a different `gateway_order_id` of that order is a duplicate: its
  row is stored as `captured`, the order row is left alone, one structured
  error log and one `PAYMENT_DUPLICATE_CAPTURED` audit row are written for
  manual refund, no invoice job is queued, and the route answers `200`.
- `payment.failed` — mark an uncaptured payment failed and write a
  `PAYMENT_FAILED` audit row. The order row is not changed: a closed order is
  never reopened, and an open order can still retry because `POST /pay`
  resets `payment_status` from `failed` to `pending`. A captured or refunded
  payment is never downgraded. A failed attempt does not release the coupon
  redemption: it stays `reserved` while the order remains open and payable.
- Refund events (`refund.processed`, `refund.created`, `refund.failed`) — log and
  ignore. Refunds are manual UPI refunds from the manager cancellation refund
  page, not Razorpay refunds. The coupon redemption becomes `refunded` only
  when that manual refund is completed.
- Unknown event names — log and ignore.

A valid event always answers `200` so Razorpay stops retrying. A missing or
invalid signature, or an invalid JSON body, answers `400`. A database or handler
failure — including a real failure to insert the invoice job (`reason: "error"`)
— answers `500` so Razorpay retries. “Invoice already exists” and “invoice job
already queued” count as success.

## Configured webhook URL

```
https://www.craftinagma.com/api/public/webhooks/razorpay
```

## Checks and rules

- Verify the `X-Razorpay-Signature` header with `RAZORPAY_WEBHOOK_SECRET` against
  the raw request body (HMAC-SHA256) before parsing or writing anything.
- The route is excluded from rate limiting in `src/proxy.ts`, so Razorpay retries
  are not answered with `429`.
- The final URL must return `200` without a redirect. Test with
  `curl -I https://www.craftinagma.com/api/public/webhooks/razorpay` and confirm
  no `301`/`302` (a redirect can turn the POST into a GET).
- Duplicate deliveries are expected. Payment-state helpers must stay idempotent:
  a repeated captured or failed event must not double-write audit rows or
  change unrelated rows.
- Capture events must carry a non-empty `currency` and a positive integer
  `amount`; both must match the stored payment exactly. A missing or invalid
  value is logged and ignored with `200` (no retry storm).
- The database rule applies here too: use `query()`, never `execute()`.

## Related files

- Route: `src/app/api/public/webhooks/razorpay/route.ts`
- Shared payment-state helpers: `src/utils/Payment/paymentState.util.ts` (capture also redeems the coupon via `markRedemptionRedeemed()` in `src/utils/Discount/discountRedemption.util.ts`)
- Razorpay signing and API helpers: `src/utils/Payment/razorpay.util.ts`
- Full order/payment flow: `README_PAYMENTS.md`
