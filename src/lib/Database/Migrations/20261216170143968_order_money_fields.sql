-- ---------------------------------------------------------------------------
-- Clearer order money field names
--
-- items_sub_total: goods lines only
-- total_before_fee: goods + delivery - discount
-- grand_total_fee_included: total_before_fee + razorpay_fee
-- ---------------------------------------------------------------------------
ALTER TABLE orders CHANGE COLUMN subtotal items_sub_total DECIMAL(10, 2) DEFAULT 0
AFTER shipping_country;
ALTER TABLE orders CHANGE COLUMN delivery_charges delivery_charges DECIMAL(10, 2) DEFAULT 0
AFTER items_sub_total;
ALTER TABLE orders CHANGE COLUMN discount discount DECIMAL(10, 2) DEFAULT 0
AFTER delivery_charges;
ALTER TABLE orders CHANGE COLUMN razorpay_fee razorpay_fee DECIMAL(10, 2) DEFAULT 0
AFTER discount;
ALTER TABLE orders CHANGE COLUMN total total_before_fee DECIMAL(10, 2) DEFAULT 0
AFTER razorpay_fee;
ALTER TABLE orders
ADD COLUMN grand_total_fee_included DECIMAL(10, 2) DEFAULT 0
AFTER total_before_fee;