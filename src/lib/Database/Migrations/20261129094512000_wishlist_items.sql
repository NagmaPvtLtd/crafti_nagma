-- Wishlist: one row per (shopper, product variant).
--
-- The row is a VARIANT, not a product: saving two versions of the same piece
-- creates two rows, and the wishlist page shows them as two separate cards.
--
-- Availability is deliberately NOT stored. It is derived at read time from the
-- product status, the variant status, `hide_stock` and `stock`, so re-enabling a
-- version makes its card reappear with no backfill.
--
-- The studio never deletes variants or products (it only toggles `status`);
-- the cascades below are a safety net for account deletion, not a live path.
CREATE TABLE wishlist_items (
    id CHAR(40) NOT NULL PRIMARY KEY,
    user_id CHAR(40) NOT NULL,
    variant_id CHAR(40) NOT NULL,
    moved_to_cart_at DATETIME DEFAULT NULL,
    created_at DATETIME NOT NULL,
    updated_at DATETIME DEFAULT NULL,
    UNIQUE KEY uq_wishlist_user_variant (user_id, variant_id),
    KEY idx_wishlist_user_created (user_id, created_at),
    KEY idx_wishlist_variant (variant_id),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (variant_id) REFERENCES product_variants(id) ON DELETE CASCADE
);
