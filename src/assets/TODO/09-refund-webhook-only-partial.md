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

- im taking away the refund thing because we will not refund through razorpay anymore. so i will update the webhook and take away refund related actions so update the documentation
