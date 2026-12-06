-- ---------------------------------------------------------------------------
-- Order items: keep history when a product or variant is deleted, and
-- snapshot the categories that earned each line so category revenue does not
-- depend on product_variants still existing.
--
-- variant_id becomes NULLable but keeps its existing RESTRICT FK. The
-- deletion routes clear it explicitly before deleting a variant, so no FK
-- name has to be dropped and the migration works on MySQL and TiDB where
-- generated FK names differ (order_items_ibfk_2 vs fk_2).
--
-- Existing rows are backfilled from the live variant and product categories.
-- New checkout code must call snapshotOrderItemCategories() after inserting
-- an order item so the snapshot stays complete.
-- ---------------------------------------------------------------------------
ALTER TABLE order_items
MODIFY COLUMN variant_id CHAR(40) NULL;
ALTER TABLE order_items
ADD COLUMN product_id CHAR(40) DEFAULT NULL;
ALTER TABLE order_items
ADD KEY idx_order_items_product (product_id);
UPDATE order_items oi
    JOIN product_variants pv ON pv.id = oi.variant_id
SET oi.product_id = pv.product_id
WHERE oi.product_id IS NULL;
CREATE TABLE order_item_categories (
    id CHAR(40) NOT NULL PRIMARY KEY,
    order_item_id CHAR(40) NOT NULL,
    category_id CHAR(40) DEFAULT NULL,
    category_name VARCHAR(100) NOT NULL,
    category_slug VARCHAR(120) NOT NULL,
    created_at DATETIME NOT NULL,
    UNIQUE KEY uq_order_item_category (order_item_id, category_slug),
    KEY idx_order_item_categories_item (order_item_id),
    KEY idx_order_item_categories_category (category_id)
);
INSERT IGNORE INTO order_item_categories (
        id,
        order_item_id,
        category_id,
        category_name,
        category_slug,
        created_at
    )
SELECT CONCAT(
        'oic_',
        LEFT(SHA2(CONCAT(oi.id, ':', c.id), 256), 36)
    ),
    oi.id,
    c.id,
    c.name,
    c.slug,
    NOW()
FROM order_items oi
    JOIN product_categories pc ON pc.product_id = oi.product_id
    JOIN categories c ON c.id = pc.category_id;