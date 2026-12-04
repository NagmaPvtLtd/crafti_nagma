-- ---------------------------------------------------------------------------
-- Customer reviews: hidden-by-default moderation and review photos
--
-- product_reviews.is_approved becomes is_hidden, with the opposite meaning:
-- TRUE means the review is waiting for an admin and never reaches the
-- storefront. New reviews default to hidden, so nothing is published until
-- an admin ticks it. Existing approved rows stay visible.
--
-- imagekit_files gains the customer_review_photo purpose. A review photo is
-- an original file, so it stores its own file_id and points at the review id
-- in entity_id (entity_type = 'product_review', source_image_id = NULL).
--
-- One change per statement on purpose: TiDB validates every clause against
-- the table as it exists BEFORE the statement.
-- ---------------------------------------------------------------------------
ALTER TABLE product_reviews
ADD COLUMN is_hidden BOOLEAN NOT NULL DEFAULT TRUE AFTER comment;
UPDATE product_reviews
SET is_hidden = CASE
        WHEN is_approved = 1 THEN FALSE
        ELSE TRUE
    END;
ALTER TABLE product_reviews
ADD UNIQUE KEY uq_product_reviews_user_variant (user_id, variant_id);
ALTER TABLE product_reviews
ADD KEY idx_product_reviews_variant (variant_id);
ALTER TABLE imagekit_files DROP CHECK chk_imagekit_files_file_purpose_variant;
ALTER TABLE imagekit_files DROP CHECK chk_imagekit_files_entity_type;
ALTER TABLE imagekit_files
MODIFY COLUMN file_purpose ENUM(
        'product_variant_image',
        'category_thumbnail',
        'discount_picture',
        'customer_review_photo'
    ) DEFAULT NULL;
ALTER TABLE imagekit_files
ADD CONSTRAINT chk_imagekit_files_entity_type CHECK (
        entity_type IN ('product_variant', 'product', 'product_review')
    );
ALTER TABLE imagekit_files
ADD CONSTRAINT chk_imagekit_files_file_purpose_variant CHECK (
        (file_purpose IS NULL)
        OR (
            file_purpose = 'product_variant_image'
            AND entity_type = 'product_variant'
            AND entity_id <> ''
        )
        OR (
            file_purpose = 'customer_review_photo'
            AND entity_type = 'product_review'
            AND entity_id <> ''
        )
    );
ALTER TABLE imagekit_files
ADD KEY idx_imagekit_files_review (entity_type, entity_id);
ALTER TABLE audit_logs
MODIFY COLUMN entity_type ENUM(
        'USER',
        'CATEGORY',
        'PRODUCT',
        'VARIANT',
        'OPTION',
        'OPTION_VALUE',
        'PERSONALIZATION',
        'FEATURE',
        'CARE_INSTRUCTION',
        'GIFT_INCLUDED',
        'IMAGEKIT_FILE',
        'CART',
        'CART_ITEM',
        'ORDER',
        'ORDER_ITEM',
        'PAYMENT',
        'TAG',
        'SYSTEM',
        'PRODUCT_REVIEW'
    ) NOT NULL;