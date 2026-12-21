# Razorpay webhooks

`POST /api/public/webhooks/razorpay` is the public Razorpay webhook route. It is
an independent second check beside the browser verify call: whichever marks the
order paid first, the other is idempotent through the shared payment-state
helpers.

## Events handled

- `payment.captured` and `order.paid` — match the stored payment by Razorpay
  order id, check amount and currency, mark `payments.captured` and
  `orders.payment_status = 'paid'`, then call idempotent
  `queueOrderInvoiceJob()` so the invoice job exists even when the webhook wins
  the race with the browser verify call.
- `payment.failed` — mark an uncaptured payment failed and keep an unpaid order
  `payment_status = 'pending'` so the shopper can retry. A captured or refunded
  payment is never downgraded.
- Refund events (`refund.processed`, `refund.created`, `refund.failed`) — log and
  ignore. Refunds are manual UPI refunds from the manager cancellation refund
  page, not Razorpay refunds.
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
- The database rule applies here too: use `query()`, never `execute()`.

## Related files

- Route: `src/app/api/public/webhooks/razorpay/route.ts`
- Shared payment-state helpers: `src/utils/Payment/paymentState.util.ts`
- Razorpay signing and API helpers: `src/utils/Payment/razorpay.util.ts`
- Full order/payment flow: `README_PAYMENTS.md`
