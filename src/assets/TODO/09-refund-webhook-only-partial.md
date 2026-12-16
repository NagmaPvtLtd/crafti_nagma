# Refund webhook is only half handled

## Current behavior
- The webhook handles `refund.processed`, `refund.created`, and `refund.failed`.
- `refund.processed` marks the payment refunded and the order refunded.
- `refund.created` and `refund.failed` are logged but do not change the database.

## Edge case to watch
- The app does not seem to initiate refunds itself yet; it only records an incoming refund event.
- That leaves a gap: if a refund is expected but the event is delayed, missed, or duplicated, the order and payment state may not match what Razorpay says.

## What to verify
- Whether refunds are ever started from the app, or only received from Razorpay.
- How the app should react when `refund.created` appears but `refund.processed` never does.
- How the app should react when `refund.failed` arrives for a refund it expected to succeed.

## Notes
- Refunds should have the same kind of state rules as captures and failures. Right now they are the weakest part of the flow.
