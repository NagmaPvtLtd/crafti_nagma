-- ---------------------------------------------------------------------------
-- Variant delivery charges
--
-- Delivery used to live only on the product, so every variant of a piece
-- shared one charge. A heavier or larger variant can cost more to ship, so the
-- variant now keeps its own value and the order uses it.
--
-- `products.delivery_charges` stays as the base value: it is copied onto every
-- new variant when the variant is generated, and the variant page has a sync
-- button that copies it again.
--
-- Existing variants start with their product's charge, so no live piece loses
-- its delivery price.
-- ---------------------------------------------------------------------------
ALTER TABLE product_variants
ADD COLUMN delivery_charges DECIMAL(10, 2) NOT NULL DEFAULT 0
AFTER compare_at_price;
UPDATE product_variants v
    JOIN products p ON p.id = v.product_id
SET v.delivery_charges = COALESCE(p.delivery_charges, 0);