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
-- MySQL and TiDB both refuse to drop a column while a foreign key still
-- uses it (ER_FK_COLUMN_CANNOT_DROP), so each foreign key must go first.
-- The two foreign keys were never named in the create migration
-- (20261208163755799_global_values.sql), so each server auto-named them on
-- its own: MySQL gives `<table>_ibfk_1` / `_2`, TiDB gives `fk_1` / `fk_2`.
-- A name written in plain SQL is wrong on the other server, so this file
-- looks the real name up in information_schema.KEY_COLUMN_USAGE, builds
-- the ALTER from it, and runs it with PREPARE / EXECUTE. One column per
-- block, in order, so a half-applied run is obvious from the log.
--
-- The user variables live on the migration connection only; the runner
-- reuses one connection for the whole file and the session ends with it.
-- They are reset to NULL at the end so nothing leaks into a later file.
-- ---------------------------------------------------------------------------
SET @gv_fk_name_1 = (
        SELECT CONSTRAINT_NAME
        FROM information_schema.KEY_COLUMN_USAGE
        WHERE TABLE_SCHEMA = DATABASE()
            AND TABLE_NAME = 'global_values'
            AND COLUMN_NAME = 'created_by'
            AND REFERENCED_TABLE_NAME IS NOT NULL
        LIMIT 1
    );
SET @gv_drop_fk_1 = IF(
        @gv_fk_name_1 IS NULL,
        'SELECT 1',
        CONCAT(
            'ALTER TABLE `global_values` DROP FOREIGN KEY `',
            @gv_fk_name_1,
            '`'
        )
    );
PREPARE gv_stmt_drop_fk_1
FROM @gv_drop_fk_1;
EXECUTE gv_stmt_drop_fk_1;
DEALLOCATE PREPARE gv_stmt_drop_fk_1;
ALTER TABLE global_values DROP COLUMN created_by;
SET @gv_fk_name_2 = (
        SELECT CONSTRAINT_NAME
        FROM information_schema.KEY_COLUMN_USAGE
        WHERE TABLE_SCHEMA = DATABASE()
            AND TABLE_NAME = 'global_values'
            AND COLUMN_NAME = 'updated_by'
            AND REFERENCED_TABLE_NAME IS NOT NULL
        LIMIT 1
    );
SET @gv_drop_fk_2 = IF(
        @gv_fk_name_2 IS NULL,
        'SELECT 1',
        CONCAT(
            'ALTER TABLE `global_values` DROP FOREIGN KEY `',
            @gv_fk_name_2,
            '`'
        )
    );
PREPARE gv_stmt_drop_fk_2
FROM @gv_drop_fk_2;
EXECUTE gv_stmt_drop_fk_2;
DEALLOCATE PREPARE gv_stmt_drop_fk_2;
ALTER TABLE global_values DROP COLUMN updated_by;
SET @gv_fk_name_1 = NULL;
SET @gv_drop_fk_1 = NULL;
SET @gv_fk_name_2 = NULL;
SET @gv_drop_fk_2 = NULL;