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

- We have the function to fetch the settings name so when in the cart page simply fetch the settings named, 'backend:cart' and if its true then we'll disable the cart button and show some sort of notice on the top that its currently disabled.
- so the user would know they cant actually make the cart purchase right now
