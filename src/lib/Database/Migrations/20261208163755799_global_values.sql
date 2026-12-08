-- ===========================================================
-- Global Values (single source of editable store numbers)
--
-- One row per named value the storefront reads at runtime instead of hard
-- coding it in a route or utility: the offline-orders figure added to the
-- landing page's completed-orders count, and anything else that needs to be
-- changed by a manager without a deploy.
--
-- `title` is the key the code asks for (OFFLINE_ORDERS_COUNT) and is unique,
-- so `getValueByTitle` always resolves one row. `description` is the human
-- label shown in the manager (e.g. "Enter the sales of product sold offline"),
-- which is what `getValueByDescription` looks up.
--
-- `value` is VARCHAR rather than a numeric type on purpose: the table holds
-- counts today and can hold a label, a percentage or a date later. The reader
-- decides how to parse it.
--
-- `is_active` lets a row stay in the manager while being ignored by the code,
-- so a figure can be switched off without deleting the key it replaced.
-- ===========================================================
CREATE TABLE global_values (
    id CHAR(40) NOT NULL PRIMARY KEY,
    title VARCHAR(100) NOT NULL,
    description VARCHAR(255) NOT NULL,
    value VARCHAR(255) NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_by CHAR(40) NOT NULL,
    updated_by CHAR(40) DEFAULT NULL,
    created_at DATETIME NOT NULL,
    updated_at DATETIME DEFAULT NULL,
    UNIQUE KEY uq_global_values_title (title),
    KEY idx_global_values_active (is_active),
    FOREIGN KEY (created_by) REFERENCES users(id),
    FOREIGN KEY (updated_by) REFERENCES users(id)
);
-- The CRUD writes CREATE / UPDATE / DELETE audit rows for these values.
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
        'PRODUCT_REVIEW',
        'GLOBAL_VALUE'
    ) NOT NULL;