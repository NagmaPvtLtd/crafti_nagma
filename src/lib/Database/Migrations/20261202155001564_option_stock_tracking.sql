-- ---------------------------------------------------------------------------
-- Option-level stock: which option actually decides whether a piece can be sold
--
-- tracks_stock - TRUE (default, today's behaviour): the storefront reads the
-- variant's own stock. FALSE: this option is only a *choice* (Set of 3,
-- Gift wrap) and never blocks a sale by itself. The stock that matters then
-- comes from another option on the same product - usually the colour.
-- stock - how many pieces of this value are left (Red = 5) for a tracking
-- option that keeps its own stock. NULL keeps the old per-variant number, so
-- every existing product behaves exactly as before.
-- hide_stock - mirror of product_variants.hide_stock: read as 0 without
-- touching the real count.
--
-- One ALTER per column on purpose: TiDB validates every clause against the
-- table as it exists BEFORE the statement.
-- ---------------------------------------------------------------------------
ALTER TABLE product_options
ADD COLUMN tracks_stock BOOLEAN NOT NULL DEFAULT TRUE;

ALTER TABLE product_option_values
ADD COLUMN stock INT DEFAULT NULL;

ALTER TABLE product_option_values
ADD COLUMN hide_stock BOOLEAN NOT NULL DEFAULT FALSE;
