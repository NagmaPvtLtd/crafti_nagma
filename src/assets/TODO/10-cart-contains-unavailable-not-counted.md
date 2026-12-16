# Unavailable cart lines and the order total

## Current behavior

- `POST /api/user/orders` refuses the order when any line is inactive or out of stock.
- Totals are computed from buyable lines at placement time.

## Edge case to watch

- A cart may contain lines that are still visible but not counted toward totals, and the shopper may not clearly understand why the total changes or why the order is blocked.
- Delivery is charged once, as the highest variant delivery charge, which can confuse shoppers who think each line adds its own delivery fee.

## What to verify

- What the shopper sees when a line becomes unavailable between adding it and placing the order. -> I think it was already clear from the start. those unavailable items now show in a i think note and they aren't considered in the cart so the invoice summary would look clean and only apply for the items which are available and ready to be bought

## Notes

- This is partly UI wording and partly ordering logic. The rule that stock does not cap a line should not be confused with the rule that an unavailable line still blocks placement.
