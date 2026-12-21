-- ---------------------------------------------------------------------------
-- Backfill grand_total_fee_included for orders created before this column
-- existed.
-- ---------------------------------------------------------------------------
UPDATE orders
SET grand_total_fee_included = COALESCE(total_before_fee, 0) + COALESCE(razorpay_fee, 0);