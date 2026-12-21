-- One-time extra personalization charge per order item (rupees).

ALTER TABLE order_items
ADD COLUMN extra_charges DECIMAL(10, 2) NOT NULL DEFAULT 0.00 AFTER price;
