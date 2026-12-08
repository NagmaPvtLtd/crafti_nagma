-- ===========================================================
-- ImageKit deletion outcomes
--
-- A file deletion is recorded before the ImageKit call and replaced by its
-- outcome, so the log ends up with exactly one row per file. That needs two
-- states the vocabulary did not have: an intent that is still in flight
-- (only visible when the process died mid-delete) and a refusal, which  the
-- old FILE_DELETED value could never say without reading as success.
-- ===========================================================

ALTER TABLE audit_logs
MODIFY COLUMN action ENUM(
        'CREATE',
        'UPDATE',
        'DELETE',
        'LOGIN',
        'LOGOUT',
        'ROLE_CHANGED',
        'STATUS_CHANGED',
        'ORDER_CREATED',
        'ORDER_STATUS_CHANGED',
        'ORDER_CANCELLED',
        'PAYMENT_CAPTURED',
        'PAYMENT_FAILED',
        'PAYMENT_REFUNDED',
        'CART_CONVERTED',
        'FILE_UPLOADED',
        'FILE_DELETED',
        'FILE_DELETION_STARTED',
        'FILE_DELETION_FAILED'
    ) NOT NULL;
