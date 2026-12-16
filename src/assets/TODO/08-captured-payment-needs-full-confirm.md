# Capture confirmation is not a single Razorpay status

## Current behavior
- `verify` accepts `authorized` and captures it.
- `verify` rejects if the final Razorpay status is not `captured`.
- The webhook trusts `payment.captured` and `order.paid`.

## Edge case to watch
- A payment can be `authorized` and then not captured in time, or captured in a way that the app sees later than expected.
- The app treats capture as the real payment point, but the outside event and the in-app fetch do not always arrive together.

## What to verify
- What happens if the verify call sees `authorized` but capture fails?
- What happens if the webhook arrives before the verify call finishes?
- What happens when Razorpay reports a status that is not `captured` but the payment was already applied by the other path?

## Notes
- Make sure the failure paths for capture are explicit. Right now they are easy to miss because the success path is the common one.
