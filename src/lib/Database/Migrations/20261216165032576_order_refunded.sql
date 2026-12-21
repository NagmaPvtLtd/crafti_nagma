-- ---------------------------------------------------------------------------
-- Order refund flag
--
-- TRUE when a cancelled paid order is marked for a manual refund. The manager
-- orders queue hides these rows; the cancellation refund page lists them.
-- ---------------------------------------------------------------------------
ALTER TABLE orders
ADD COLUMN order_refunded BOOLEAN NOT NULL DEFAULT FALSE
AFTER payment_lock_until;