# Razorpay fee is calculated on the subtotal, not the order total

## Current behavior
- `razorpay_fee` is 2% of the goods subtotal plus 18% GST on that fee.
- The fee is stored on `orders.razorpay_fee` and does not change what `orders.total` means.

## Edge case to watch
- If any code path rebuilds the payable amount from `total` instead of `subtotal + razorpay_fee`, the fee can be applied to the wrong base.
- The fee quote endpoint is display-only. A client can show one number, but the order placement recalculates the fee from the cart lines.

## What to verify
- Every place that computes the payable amount uses `subtotal` for the fee, not `total`.
- The order invoice and admin payment views show the fee separately and do not fold it into `total`.
- The fee is not recomputed from a value that already includes the fee.

## Notes
- This is a money-model rule. Once the fee is stored correctly at placement, the main risk is later reads or recalculations that forget the original base.
