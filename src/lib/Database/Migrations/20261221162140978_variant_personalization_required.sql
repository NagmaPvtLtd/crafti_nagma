-- Makes personalization mandatory before a variant can be added to the cart.

ALTER TABLE product_variants
ADD COLUMN personalization_required BOOLEAN NOT NULL DEFAULT FALSE
AFTER personalization_date_enabled;
