CREATE TABLE discount_audit_logs (
    id CHAR(40) NOT NULL PRIMARY KEY,
    admin_id CHAR(40) NOT NULL,
    discount_id CHAR(40) NOT NULL,
    action VARCHAR(32) NOT NULL,
    old_values JSON DEFAULT NULL,
    new_values JSON DEFAULT NULL,
    created_at DATETIME NOT NULL,
    KEY idx_discount_audit_logs_discount_created (discount_id, created_at),
    KEY idx_discount_audit_logs_admin_created (admin_id, created_at)
);
