-- ---------------------------------------------------------------------------
-- Product reviews: a purchase signal for the moderation queue
--
-- verified_purchase records, at submission time, whether the reviewer has a
-- non-cancelled order that contains this version. The admin review page shows
-- it as a chip (Confirmed / Not ordered); it never blocks a review from being
-- written. Existing rows are backfilled once so the queue does not start out
-- claiming nobody bought anything.
-- ---------------------------------------------------------------------------
ALTER TABLE product_reviews
ADD COLUMN verified_purchase BOOLEAN NOT NULL DEFAULT FALSE
AFTER is_hidden;
UPDATE product_reviews
SET verified_purchase = TRUE
WHERE variant_id IS NOT NULL
  AND user_id IS NOT NULL
  AND EXISTS (
    SELECT 1
    FROM order_items oi
      JOIN orders o ON o.id = oi.order_id
    WHERE oi.variant_id = product_reviews.variant_id
      AND o.user_id = product_reviews.user_id
      AND o.order_status <> 'cancelled'
  );