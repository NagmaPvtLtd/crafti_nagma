# Verify call and webhook can both run

## Current behavior

- `verify` fetches from Razorpay and calls `applyCapturedPayment`.
- The webhook also calls `applyCapturedPayment` for `payment.captured` or `order.paid`.

## Edge case to watch

- Both paths can reach the same payment. `applyCapturedPayment` is written to be idempotent, but there are still several places where a mismatch can happen: amount, currency, gateway payment id, and the audit row.

## What to verify

- A verify call after the webhook already marked the payment captured: does it return success cleanly without writing a second audit row? -> if order is paid + payment verify successfully + webhook also returning the same = its good. do not do anything now. we move on
- A webhook retry after a verify call: does it land on the same result? -> as when the webhook gets an event then we will verify that same order id that check if both are correctly paid status or not, if webhook ents not paid then we'll update the order to payment status: pending
- What happens when the webhook and the verify call disagree on amount or currency? -> it will not mark the order as paid

## Notes

- Idempotency should be proven by the error paths too, not only the success path.
