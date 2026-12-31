CREATE TABLE discount_redemption_events (
    id CHAR(40) NOT NULL PRIMARY KEY,
    redemption_id CHAR(40) NOT NULL,
    from_status ENUM('reserved', 'redeemed', 'released', 'refunded') DEFAULT NULL,
    to_status ENUM('reserved', 'redeemed', 'released', 'refunded') NOT NULL,
    reason VARCHAR(255) DEFAULT NULL,
    created_at DATETIME NOT NULL,
    KEY idx_discount_redemption_events_redemption_created (redemption_id, created_at)
);
