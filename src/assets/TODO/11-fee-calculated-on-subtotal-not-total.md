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

- i'll tell you what, make a migration file and use the current timestamp and what you need to do is update the orders table so the orders field:

  subtotal DECIMAL(10, 2) NOT NULL,
  delivery_charges DECIMAL(10, 2) DEFAULT 0,
  razorpay_fee DECIMAL(10, 2) NOT NULL DEFAULT 0,
  discount DECIMAL(10, 2) DEFAULT 0,
  total DECIMAL(10, 2) NOT NULL,

  becomes

  and we put these after the field: shipping_country so make sure to use 'AFTER' because i want them in a correct position

  items_sub_total DECIMAL(10, 2) DEFAULT 0,
  delivery_charges DECIMAL(10, 2) DEFAULT 0,
  discount DECIMAL(10, 2) DEFAULT 0,
  razorpay_fee DECIMAL(10, 2) DEFAULT 0,
  total_before_fee DECIMAL(10, 2) DEFAULT 0,
  grand_total_fee_included DECIMAL(10, 2) DEFAULT 0,

- then update the LATEST_SCHEMA.sql file as well
- now update the frontend and api which uses these fields because now we have set the correct field name so it will be less confusing.
