# Cancellation before payment is not explicit enough

## Current behavior
- The cancellation/refund policy says the order can be cancelled before payment.
- The cancellation endpoint handles a `pending` order by cancelling it on the spot.

## Edge case to watch
- The policy and the code both show that an unpaid order can be cancelled, but the shopper-facing wording may not make this obvious enough.
- A shopper who paid and then tries to cancel may expect the same behavior as before payment.

## What to verify
- The policy page should clearly say the order can be cancelled before payment.
- The policy page should clearly say a paid order may carry a 100% cancellation penalty.
- The cancellation page or order page should not suggest that paid orders are always refundable.

## Notes
- This is a documentation and wording issue, not a code bug, but it can still cause support confusion.
