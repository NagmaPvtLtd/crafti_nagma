-- Enables the text personalization input for a variant.

ALTER TABLE product_variants
ADD COLUMN personalization_text_enabled BOOLEAN NOT NULL DEFAULT FALSE
AFTER personalization_enabled;
