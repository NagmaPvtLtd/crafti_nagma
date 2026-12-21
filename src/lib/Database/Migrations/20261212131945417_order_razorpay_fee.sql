-- ---------------------------------------------------------------------------
-- Order Razorpay fee
--
-- The payment gateway takes a 2% fee on what the shopper pays for the goods
-- (subtotal + delivery_charges - discount), and 18% GST is charged on that fee.
-- The order stores the final amount, fee plus GST, so the invoice can show the
-- exact deduction without recalculating an old rate later.
--
-- Example: subtotal 10000, delivery 0, discount 0
--   fee = 2% of 10000 = 200
--   GST = 18% of 200 = 36
--   razorpay_fee = 236
--
-- The column sits after delivery_charges, next to the other money columns.
-- Orders placed before this migration keep 0.
-- ---------------------------------------------------------------------------
ALTER TABLE orders
ADD COLUMN razorpay_fee DECIMAL(10, 2) NOT NULL DEFAULT 0
AFTER delivery_charges;