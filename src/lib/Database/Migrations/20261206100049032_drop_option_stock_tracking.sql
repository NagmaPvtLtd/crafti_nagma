-- ---------------------------------------------------------------------------
-- Remove option-level stock.
--
-- Stock now lives only on product_variants. Nothing reads or writes these
-- three columns any more, so they are dropped instead of lingering as dead
-- data. One column per statement: TiDB validates each ALTER against the
-- table as it exists before that statement.
-- ---------------------------------------------------------------------------
ALTER TABLE product_options DROP COLUMN tracks_stock;
ALTER TABLE product_option_values DROP COLUMN stock;
ALTER TABLE product_option_values DROP COLUMN hide_stock;