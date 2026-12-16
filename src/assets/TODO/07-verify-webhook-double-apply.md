# Verify call and webhook can both run

## Current behavior
- `verify` fetches from Razorpay and calls `applyCapturedPayment`.
- The webhook also calls `applyCapturedPayment` for `payment.captured` or `order.paid`.

## Edge case to watch
- Both paths can reach the same payment. `applyCapturedPayment` is written to be idempotent, but there are still several places where a mismatch can happen: amount, currency, gateway payment id, and the audit row.

## What to verify
- A verify call after the webhook already marked the payment captured: does it return success cleanly without writing a second audit row?
- A webhook retry after a verify call: does it land on the same result?
- What happens when the webhook and the verify call disagree on amount or currency?

## Notes
- Idempotency should be proven by the error paths too, not only the success path.
