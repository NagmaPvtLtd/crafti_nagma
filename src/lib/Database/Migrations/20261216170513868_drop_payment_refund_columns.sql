-- ---------------------------------------------------------------------------
-- Manual UPI refunds are tracked on the order and payment status. The old
-- Razorpay refund columns are no longer written or read.
-- ---------------------------------------------------------------------------
ALTER TABLE payments DROP COLUMN refunded_at;
ALTER TABLE payments DROP COLUMN refund_amount;