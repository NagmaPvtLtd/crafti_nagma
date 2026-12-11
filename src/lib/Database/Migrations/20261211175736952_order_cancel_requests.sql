-- ---------------------------------------------------------------------------
-- Order cancel requests
--
-- A pending order can be cancelled by the shopper alone (`orders.order_status`
-- goes to `cancelled` from the orders page). Once the studio accepts it the
-- material may already be cut, so the shopper can only ask. This table holds
-- that ask: one row per request, decided by a manager.
--
-- status: pending while the manager has not answered, approved when the
-- order was cancelled because of it, rejected when the studio keeps the
-- order. A rejected row stays, and its presence stops the shopper from
-- asking again for the same order.
--
-- The order's own status is the truth for everything else. Approval also
-- writes `orders.order_status = 'cancelled'` and `orders.cancelled_at` in the
-- same transaction, so a reader never sees an approved request on a live
-- order.
-- ---------------------------------------------------------------------------
CREATE TABLE order_cancel_requests (
    id CHAR(40) NOT NULL PRIMARY KEY,
    order_id CHAR(40) NOT NULL,
    user_id CHAR(40) DEFAULT NULL,
    reason VARCHAR(500) DEFAULT NULL,
    status ENUM('pending', 'approved', 'rejected') NOT NULL DEFAULT 'pending',
    decided_by CHAR(40) DEFAULT NULL,
    decided_at DATETIME DEFAULT NULL,
    created_at DATETIME NOT NULL,
    updated_at DATETIME DEFAULT NULL,
    KEY idx_ocr_order_created (order_id, created_at),
    KEY idx_ocr_status_created (status, created_at),
    FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE
    SET NULL,
        FOREIGN KEY (decided_by) REFERENCES users(id) ON DELETE
    SET NULL
);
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
        'ORDER_CANCEL_REQUESTED',
        'ORDER_CANCEL_APPROVED',
        'ORDER_CANCEL_REJECTED',
        'PAYMENT_CAPTURED',
        'PAYMENT_FAILED',
        'PAYMENT_REFUNDED',
        'CART_CONVERTED',
        'FILE_UPLOADED',
        'FILE_DELETED',
        'FILE_DELETION_STARTED',
        'FILE_DELETION_FAILED'
    ) NOT NULL;