-- Lets a variant offer shopper personalization.

ALTER TABLE product_variants
ADD COLUMN personalization_enabled BOOLEAN NOT NULL DEFAULT FALSE
AFTER hide_stock;
