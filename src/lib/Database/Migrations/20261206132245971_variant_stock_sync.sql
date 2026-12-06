-- ---------------------------------------------------------------------------
-- Synced variant stock.
--
-- A variant may draw its stock from other variants of the same product instead
-- of holding its own count. One row per source. No row means the variant owns
-- its stock (the previous behaviour). The effective count is never written back:
-- every read resolves it, so it can never go stale.
--
-- Both foreign keys cascade, so deleting (or regenerating) a variant removes
-- the links that name it and its dependants fall back to their own stock.
-- ---------------------------------------------------------------------------
CREATE TABLE product_variant_stock_syncs (
    variant_id CHAR(40) NOT NULL,
    source_variant_id CHAR(40) NOT NULL,
    created_at DATETIME NOT NULL,
    PRIMARY KEY (variant_id, source_variant_id),
    KEY idx_pvss_source (source_variant_id),
    FOREIGN KEY (variant_id) REFERENCES product_variants(id) ON DELETE CASCADE,
    FOREIGN KEY (source_variant_id) REFERENCES product_variants(id) ON DELETE CASCADE
);