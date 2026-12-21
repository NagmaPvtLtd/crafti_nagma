-- ---------------------------------------------------------------------------
-- Shopper UPI ID
--
-- Used by the studio to send a manual refund after a paid order is cancelled.
-- ---------------------------------------------------------------------------
ALTER TABLE users
ADD COLUMN upi_id VARCHAR(100) DEFAULT NULL
AFTER gstin;