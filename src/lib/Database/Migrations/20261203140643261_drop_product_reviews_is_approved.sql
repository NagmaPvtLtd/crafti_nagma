-- ---------------------------------------------------------------------------
-- Product reviews: the legacy approval flag is gone
--
-- is_hidden (added by the previous migration) carries the state now:
-- TRUE = waiting for an admin, FALSE = visible on the storefront.
-- ---------------------------------------------------------------------------
ALTER TABLE product_reviews DROP COLUMN is_approved;