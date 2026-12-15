-- ---------------------------------------------------------------------------
-- Order payment lock
--
-- One order can have only one active Razorpay checkout. `payment_lock_until`
-- stores when the current 5-minute lock ends; a new pay attempt is refused
-- while this timestamp is in the future. The cancel-payment call clears it
-- when the shopper closes the checkout early.
-- ---------------------------------------------------------------------------
ALTER TABLE orders
ADD COLUMN payment_lock_until DATETIME DEFAULT NULL AFTER payment_status;
