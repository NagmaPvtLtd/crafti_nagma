# Order status and payment status can disagree

## Current behavior

- `orders.order_status` and `orders.payment_status` are two separate fields.
- `pay` works only when `order_status = 'accepted'`.
- `verify` and the webhook mark `payment_status = 'paid'` and clear the lock.

## Edge case to watch

- An order can be `accepted` but still unpaid, or paid but not yet moved into the next order status.
- Cancelling an unpaid order and cancelling a paid order are not the same thing, and the code paths around them may not be clearly separated.

## What to verify

- Which order statuses block payment, and which ones allow a cancellation request?
- What happens to `payment_status` when an order is cancelled before payment?
- What happens when a payment succeeds after the order was already changed in another way?

## Notes

- the logic is simple
- before its paid that order can be cancelled by the user fully
- when paid -> then the user cannot cancel fully -> they will have to request for cancellation -> and upon manager accepting -> then only it'll cancel
- do not think too much
