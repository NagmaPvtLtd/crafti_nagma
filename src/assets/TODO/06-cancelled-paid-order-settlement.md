# Cancellation after payment and settlement

## Current behavior
- A paid order can be cancelled only through a cancellation request, not directly by the shopper.
- The payment state helpers can mark a payment as `refunded`.

## Edge case to watch
- There is no clearly described flow for what happens when a paid order is cancelled: does the payment get refunded, does it become non-refundable, who triggers it, and what does the shopper see?
- The cancellation penalty mentioned in the policy is 100% for paid orders, but the implementation path for that decision is not visible in one place.

## What to verify
- Whether cancelling a paid order should ever trigger a refund, or should always be non-refundable.
- Who is allowed to issue a refund after a cancellation is approved.
- What the shopper and the staff pages show after a paid order is cancelled.

## Notes
- Before adding any refund logic for cancellations, decide the business rule first: refund, no refund, or case by case.
