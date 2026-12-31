CREATE TABLE discounts (
    id CHAR(40) NOT NULL PRIMARY KEY,
    code VARCHAR(64) NOT NULL COLLATE utf8mb4_general_ci,
    applies_to ENUM('items_subtotal', 'delivery_fee', 'razorpay_fee') NOT NULL,
    value_type ENUM('flat', 'percent') NOT NULL,
    value BIGINT UNSIGNED NOT NULL,
    max_discount BIGINT UNSIGNED DEFAULT NULL,
    conditions JSON NOT NULL,
    usage_limit INT UNSIGNED DEFAULT NULL,
    per_user_limit INT UNSIGNED DEFAULT NULL,
    priority INT NOT NULL DEFAULT 0,
    starts_at DATETIME DEFAULT NULL,
    ends_at DATETIME DEFAULT NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at DATETIME NOT NULL,
    updated_at DATETIME DEFAULT NULL,
    UNIQUE KEY uq_discounts_code (code),
    KEY idx_discounts_active_window (is_active, starts_at, ends_at)
);
