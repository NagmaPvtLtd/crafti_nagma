# Order placement does not snapshot stock

## Current behavior

- Order placement copies price, name, SKU, and category snapshot, but does not snapshot stock.
- Stock is not a ceiling at placement time.

## Edge case to watch

- Because stock is not snapshotted, later reading of an old order cannot show the stock that existed when the order was placed.
- That may be intentional, but if any future feature expects the snapshot, it will not find it.

## What to verify

- Whether any order history or invoice feature relies on the stored stock at placement time.
- Whether the lack of a stock snapshot matters for cancelled orders, refunds, or admin review.

## Notes

- If stock snapshot is needed later, add it deliberately instead of assuming it exists now.

## admin note

- this is dogshit ticket, we dont care about how much stock this product had in the past. delete this ticket.
