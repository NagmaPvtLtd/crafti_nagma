-- ===========================================================
-- Suggestions (one-way customer feedback, customers only)
--
-- A signed-in customer writes one message and it lands in the admin inbox
-- as `pending`. The customer is done at that point: there is no list of
-- their own submissions, no status page, no reply and no notification.
--
-- `user_id` is required, not nullable. A suggestion only exists because an
-- account sent it, so the inbox never holds a message nobody can be held
-- to. Deleting the account deletes its suggestions with it
-- (`ON DELETE CASCADE`) instead of leaving unattributable rows behind.
--
-- `status` is the whole moderation model: four values, freely movable in
-- any direction, with no state machine and no history table. The audit
-- log is the history.
--
-- Name, email, phone and picture are never copied onto this row. The
-- admin reads them live from `users`, so the details it acts on are the
-- true ones.
-- Docs: src/assets/docs/Project_Based/README_SUGGESTIONS.md
-- ===========================================================
CREATE TABLE suggestions (
    id CHAR(40) NOT NULL PRIMARY KEY,
    user_id CHAR(40) NOT NULL,
    message VARCHAR(2000) NOT NULL,
    status ENUM('pending', 'considered', 'approved', 'completed')
        NOT NULL DEFAULT 'pending',
    created_at DATETIME NOT NULL,
    updated_at DATETIME DEFAULT NULL,
    updated_by CHAR(40) DEFAULT NULL,
    KEY idx_suggestions_status_created (status, created_at),
    KEY idx_suggestions_created (created_at),
    KEY idx_suggestions_user_created (user_id, created_at),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL
);

-- Admin status changes and deletions are audited under this new entity type.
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
        'GLOBAL_VALUE',
        'SUGGESTION'
    ) NOT NULL;
