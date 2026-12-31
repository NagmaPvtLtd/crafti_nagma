CREATE TABLE discount_redemptions (
    id CHAR(40) NOT NULL PRIMARY KEY,
    discount_id CHAR(40) NOT NULL,
    user_id CHAR(40) NOT NULL,
    order_id CHAR(40) NOT NULL,
    applies_to ENUM('items_subtotal', 'delivery_fee', 'razorpay_fee') NOT NULL,
    amount_before BIGINT UNSIGNED NOT NULL,
    discount_amount BIGINT UNSIGNED NOT NULL,
    amount_after BIGINT UNSIGNED NOT NULL,
    discount_snapshot JSON NOT NULL,
    status ENUM('reserved', 'redeemed', 'released', 'refunded') NOT NULL DEFAULT 'reserved',
    created_at DATETIME NOT NULL,
    updated_at DATETIME DEFAULT NULL,
    UNIQUE KEY uq_discount_redemptions_order (order_id),
    KEY idx_discount_redemptions_discount_status (discount_id, status),
    KEY idx_discount_redemptions_user_discount (user_id, discount_id),
    KEY idx_discount_redemptions_status_created (status, created_at)
);
