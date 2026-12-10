import type { PoolConnection } from "mysql2/promise";

import { getCurrentDateTime } from "../ValueFetcher/getDateTime.util";

/**
 * Copy the product's current categories onto an order item.
 *
 * Checkout must call this immediately after inserting the order item, inside
 * the same transaction. The snapshot is deliberately independent of
 * `product_categories` and `categories`, so deleting the product, its
 * categories, or its variants never changes historical category revenue.
 *
 * The deterministic id makes the insert idempotent; re-running it for the same
 * item/category pair is a no-op. `now` is passed by checkout so the snapshot
 * row carries the same UTC timestamp as the order it belongs to.
 */
export async function snapshotOrderItemCategories(
  conn: PoolConnection,
  orderItemId: string,
  productId: string,
  now: string = getCurrentDateTime(),
): Promise<void> {
  /* product_id is the order line's durable link to its product. It survives a
     variant delete (variant_id becomes NULL), so product-scoped order checks
     and reporting never depend on a variant row still existing. */
  await conn.query(
    `UPDATE order_items
        SET product_id = COALESCE(product_id, ?)
      WHERE id = ?`,
    [productId, orderItemId],
  );

  await conn.query(
    `INSERT IGNORE INTO order_item_categories
        (id, order_item_id, category_id, category_name, category_slug, created_at)
     SELECT CONCAT('oic_', LEFT(SHA2(CONCAT(?, ':', c.id), 256), 36)),
            ?, c.id, c.name, c.slug, ?
       FROM product_categories pc
       JOIN categories c ON c.id = pc.category_id
      WHERE pc.product_id = ?`,
    [orderItemId, orderItemId, now, productId],
  );
}
