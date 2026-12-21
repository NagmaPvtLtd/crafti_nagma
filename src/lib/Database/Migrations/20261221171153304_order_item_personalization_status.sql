-- Manager decision on an order item's personalization: pending, accepted or rejected.

ALTER TABLE order_items
ADD COLUMN personalization_status ENUM('pending', 'accepted', 'rejected') NOT NULL DEFAULT 'pending'
AFTER personalization_data;
