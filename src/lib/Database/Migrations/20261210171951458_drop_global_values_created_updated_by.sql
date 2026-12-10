-- ---------------------------------------------------------------------------
-- Global values: owner columns are not needed.
--
-- A global value is a store setting, not user content. Nobody needs to
-- know which manager created or last edited a row in this table, and the
-- NOT NULL foreign key on created_by also blocked the service from
-- creating a missing row on its own. Dropping both columns removes that
-- block: GlobalValues can now create a known key with its default value
-- without an owner.
--
-- Dropping a column also drops the foreign key on it, so the unnamed FKs
-- from the create migration (global_values_ibfk_1 / _2) go away with the
-- columns. One column per statement: TiDB validates each ALTER against
-- the table as it exists before that statement.
-- ---------------------------------------------------------------------------
ALTER TABLE global_values DROP COLUMN created_by;
ALTER TABLE global_values DROP COLUMN updated_by;
