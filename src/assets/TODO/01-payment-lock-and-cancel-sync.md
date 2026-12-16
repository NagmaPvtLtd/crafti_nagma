# Payment lock and cancel-payment sync

## Current behavior

- `POST /api/user/orders/[orderId]/pay` sets `orders.payment_lock_until` 5 minutes ahead and refuses new attempts while it is in the future.
- `POST /api/user/orders/[orderId]/cancel-payment` clears `payment_lock_until` only when no active `created`/`authorized` payment row remains for the order.

## Edge case to watch

- A payment row can still be `created` or `authorized` when `cancel-payment` clears the lock. The order lock can disappear while a live checkout attempt still exists and is younger than 5 minutes.
- The `PAYMENT_LOCK_MS` window and the lock stored on the order row are two separate things. They can drift apart, especially when a cancel call touches one side of the check but not the other.

## What to verify

- A closed checkout that leaves a `created`/`authorized` row: can a second pay attempt start before the 5-minute lock expires?
- `cancel-payment` when there is one active row and one expired row: which rows get marked failed, and does the lock clear only when it should?
- The minimum `retryAfterMinutes` value when the lock and the active row point to different end times.

## Notes

- Fix this before changing any timeout values. The lock behavior should be a single source of truth, not a mix of the order row and the newest payment row.

## Admin note

- goal is simple

1. you click on pay button
2. we pass the 5 minute in that razorpay checkout window like this "timeout: 300," in options json object of the razorpay window checkout thing so when clicking on pay the checkout would have 5 minute to pay
