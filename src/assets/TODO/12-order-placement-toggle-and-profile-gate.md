# Order placement depends on a toggle and a profile gate

## Current behavior
- `POST /api/user/orders` checks a `backend:place_order` toggle before placing the order.
- It also refuses the order when the checkout profile is incomplete.

## Edge case to watch
- A shopper with an incomplete profile may keep trying to place the order and see the same refusal repeatedly.
- A super admin may turn ordering off or on, and the shopper may still have a cart ready, which can make the refusal feel sudden.

## What to verify
- The error the shopper receives when the toggle is off.
- The error the shopper receives when the profile is incomplete.
- Whether the cart state is preserved correctly between attempts.

## Notes
- These are not bugs, but the shopper experience around them should be consistent. The refusal reason should be clear in both cases.
