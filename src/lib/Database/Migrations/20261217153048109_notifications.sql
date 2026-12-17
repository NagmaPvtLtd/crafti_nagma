-- ---------------------------------------------------------------------------
-- Notifications
--
-- One row per recipient. A creator targets either one user (`user_id`) or a
-- role (`audience_role`, expanded at write time): the role and every role
-- above it, or only that role when `only_role` was requested.
--
-- type is one of: order_placed, order_status_changed,
-- cancel_request_approved, cancel_request_rejected.
-- read_at is NULL while unread, and the UTC moment the user read the row
-- after that. link is the in-app path opened when the row is clicked.
-- metadata holds the ids and numbers behind the message (order id, order
-- number, refund flag) and is never shown directly in the UI.
-- ---------------------------------------------------------------------------
CREATE TABLE notifications (
    id CHAR(40) NOT NULL PRIMARY KEY,
    user_id CHAR(40) NOT NULL,
    type VARCHAR(50) NOT NULL,
    title VARCHAR(255) NOT NULL,
    body VARCHAR(500) NOT NULL,
    link VARCHAR(255) DEFAULT NULL,
    metadata JSON DEFAULT NULL,
    read_at DATETIME DEFAULT NULL,
    created_at DATETIME NOT NULL,
    KEY idx_notifications_user_created (user_id, created_at),
    KEY idx_notifications_user_read (user_id, read_at),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
