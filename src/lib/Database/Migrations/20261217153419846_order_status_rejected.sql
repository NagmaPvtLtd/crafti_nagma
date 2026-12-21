-- ---------------------------------------------------------------------------
-- Add rejected to orders.order_status
--
-- Shopper direct cancellations stay cancelled. A cancellation made from the
-- manager side (approving a cancellation request or picking rejected in the
-- status picker) closes the order as rejected.
-- ---------------------------------------------------------------------------
ALTER TABLE orders
MODIFY COLUMN order_status ENUM(
        'pending',
        'accepted',
        'crafting_in_progress',
        'slight_delay',
        'almost_done',
        'shipped',
        'delivered',
        'cancelled',
        'rejected'
    ) DEFAULT 'pending';