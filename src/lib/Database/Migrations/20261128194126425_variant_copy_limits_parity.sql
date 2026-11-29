-- ---------------------------------------------------------------------------
-- Variant copy fields share the base product's storage limits.
--
-- A variant is seeded from its base product (generation copies the description,
-- the processing time, the brief description and the dimensions) and the variant
-- page can re-copy name / description with its sync buttons. The two tables must
-- therefore accept the same strings: products.name is VARCHAR(255) and
-- products.description is TEXT DEFAULT NULL.
--
-- One change per statement: TiDB validates a multi-change ALTER against the
-- table as it was before the statement.
-- ---------------------------------------------------------------------------

ALTER TABLE product_variants
MODIFY COLUMN description TEXT DEFAULT NULL;

ALTER TABLE product_variants
MODIFY COLUMN name VARCHAR(255) DEFAULT NULL;
