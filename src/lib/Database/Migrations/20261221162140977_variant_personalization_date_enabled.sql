-- Enables the date and time personalization input for a variant.

ALTER TABLE product_variants
ADD COLUMN personalization_date_enabled BOOLEAN NOT NULL DEFAULT FALSE
AFTER personalization_text_enabled;
