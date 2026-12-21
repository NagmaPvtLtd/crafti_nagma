-- ---------------------------------------------------------------------------
-- Allow order invoice PDFs in imagekit_files.
--
-- Adds entity_type 'order' and file_purpose 'order_invoice_pdf'. The old
-- CHECK constraints are dropped first (guarded, so a TiDB cluster that ignores
-- CHECK constraints does not fail), then the enum is widened and the checks
-- are re-added with the invoice case.
-- ---------------------------------------------------------------------------
SET @chk_name = (
    SELECT CONSTRAINT_NAME
      FROM information_schema.TABLE_CONSTRAINTS
     WHERE TABLE_SCHEMA = DATABASE()
       AND TABLE_NAME = 'imagekit_files'
       AND CONSTRAINT_NAME = 'chk_imagekit_files_file_purpose_variant'
     LIMIT 1
);
SET @drop_chk = IF(
    @chk_name IS NULL,
    'SELECT 1',
    CONCAT('ALTER TABLE `imagekit_files` DROP CONSTRAINT `', @chk_name, '`')
);
PREPARE stmt_drop_purpose FROM @drop_chk;
EXECUTE stmt_drop_purpose;
DEALLOCATE PREPARE stmt_drop_purpose;

SET @chk_name = (
    SELECT CONSTRAINT_NAME
      FROM information_schema.TABLE_CONSTRAINTS
     WHERE TABLE_SCHEMA = DATABASE()
       AND TABLE_NAME = 'imagekit_files'
       AND CONSTRAINT_NAME = 'chk_imagekit_files_entity_type'
     LIMIT 1
);
SET @drop_chk = IF(
    @chk_name IS NULL,
    'SELECT 1',
    CONCAT('ALTER TABLE `imagekit_files` DROP CONSTRAINT `', @chk_name, '`')
);
PREPARE stmt_drop_entity FROM @drop_chk;
EXECUTE stmt_drop_entity;
DEALLOCATE PREPARE stmt_drop_entity;
SET @chk_name = NULL, @drop_chk = NULL;

ALTER TABLE imagekit_files
MODIFY COLUMN file_purpose ENUM(
    'product_variant_image',
    'category_thumbnail',
    'discount_picture',
    'customer_review_photo',
    'order_invoice_pdf'
) DEFAULT NULL;

ALTER TABLE imagekit_files
ADD CONSTRAINT chk_imagekit_files_entity_type CHECK (
    entity_type = 'product_variant'
    OR entity_type = 'product'
    OR entity_type = 'product_review'
    OR entity_type = 'order'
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
    OR (
        file_purpose = 'order_invoice_pdf'
        AND entity_type = 'order'
        AND entity_id <> ''
    )
);
