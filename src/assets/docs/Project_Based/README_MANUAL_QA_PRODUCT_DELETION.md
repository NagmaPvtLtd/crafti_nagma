# Manual QA — Product & Variant Deletion, Option Retirement, Category History

**Change under test:** product/variant hard delete, option-change retirement and immutable order-category snapshots.
**Migration:** `src/lib/Database/Migrations/20261206072441711_order_items_history_and_category_snapshots.sql`.
**Status:** the migration has **not** been applied in this workspace. Apply it to the staging database before starting.

> Run this checklist only on staging. Product and variant delete permanently removes database rows and ImageKit originals. There is no undo.

## 1. What is covered

- Base-product delete with the two-step impact dialog and the active-order gate.
- Single-variant delete with cart, wishlist, image, review and order-history handling.
- Option/value removal and option addition, including variants that must be disabled instead of deleted.
- Shared-photo cleanup and automatic disabling of photo-less sibling variants.
- Regeneration of a deleted combination.
- Public-storefront filtering of incomplete (Outdated) variants.
- Category revenue that survives product/variant deletion through `order_item_categories`.
- A small regression pass over cart, wishlist, product status and i18n.

## 2. Safety and access

- [ ] Work on a staging branch/database, never production.
- [ ] Confirm ImageKit staging credentials are active. Deletion removes remote files, not just DB rows.
- [ ] Take a database snapshot and note the ImageKit folder for the test product.
- [ ] Use disposable products. Do not use a real customer product.
- [ ] Have three sessions ready: manager, admin, and customer.
- [ ] Keep browser DevTools open on the Network tab for the direct-API checks.

## 3. Preconditions

### 3.1 Apply and verify the migration

Use the project's normal migration process, then verify:

```sql
SHOW COLUMNS FROM order_items LIKE 'variant_id';       -- Null must be YES
SHOW COLUMNS FROM order_items LIKE 'product_id';       -- must exist
SHOW INDEX FROM order_items WHERE Key_name = 'idx_order_items_product';
SHOW TABLES LIKE 'order_item_categories';
```

Expected: `variant_id` is nullable, `product_id` exists with its index, and `order_item_categories` exists.

If the migration is not applied, stop. The delete routes depend on the nullable `variant_id` and the snapshot table.

### 3.2 Test fixtures

Create these in the manager UI. Write down every id; the SQL checks below need them.

**P1 — full product (product-delete tests)**

- Options: Colour = Red, Blue; Size = S, M.
- Generate four variants.
- Activate at least two variants with a name, short description, description and a photo.
- Add a category, a tag, a feature and a care instruction. (Gift/personalization tables exist, but there is no manager UI for them; the delete code still removes any seeded rows.)
- Add an approved review to one variant; include a photo if the review UI supports uploads.
- Add one variant to a customer cart and wishlist.

**P2 — product with no variants**

- Product with one option/value, one category, no variants, no images and no orders. Used for the simplest delete path. (Create requires at least one option, so “no options” is not possible through the UI.)

**P3 — shared-photo product (variant-delete tests)**

- Options: Colour = Red, Blue; Size = S, M.
- V1 `Red / S`: active, has its own original photo.
- V2 `Red / M`: active, has **no own photo** and uses **Choose existing** to link V1's photo.
- V3 `Blue / S`: active, has its own original photo.
- V4 `Blue / M`: inactive, no order. Used for regeneration.

V2 must have only the borrowed photo, so deleting V1 makes V2 photo-less.

### 3.3 Order fixture

Checkout does not exist in this repo and the current orders table is empty, so the order-gate and category-history tests need a small SQL fixture.

Replace `<variant-id>` with a real variant id. Run this on staging only.

```sql
SET @variant_id = '<variant-id>';
SET @product_id = (SELECT product_id FROM product_variants WHERE id = @variant_id);
SET @order_id = CONCAT('qa_ord_', LEFT(REPLACE(UUID(), '-', ''), 32));
SET @order_item_id = CONCAT('qa_oi_', LEFT(REPLACE(UUID(), '-', ''), 32));

INSERT INTO orders (
  id, order_number, shipping_first_name, shipping_phone,
  shipping_address_line_1, shipping_city, shipping_state,
  shipping_postal_code, subtotal, delivery_charges, discount, total,
  order_status, payment_status, created_at
) VALUES (
  @order_id, CONCAT('QA-', @order_id), 'QA', '9999999999',
  'QA address', 'QA City', 'QA State', '000000', 100, 0, 0, 100,
  'pending', 'pending', NOW()
);

INSERT INTO order_items (
  id, order_id, product_id, variant_id, product_name, variant_name, sku,
  price, quantity, total, created_at
)
SELECT @order_item_id, @order_id, pv.product_id, pv.id, p.name, pv.name,
       pv.sku, 100, 1, 100, NOW()
  FROM product_variants pv
  JOIN products p ON p.id = pv.product_id
 WHERE pv.id = @variant_id;

INSERT INTO order_item_categories (
  id, order_item_id, category_id, category_name, category_slug, created_at
)
SELECT CONCAT('oic_', LEFT(SHA2(CONCAT(@order_item_id, ':', c.id), 256), 36)),
       @order_item_id, c.id, c.name, c.slug, NOW()
  FROM product_variants pv
  JOIN product_categories pc ON pc.product_id = pv.product_id
  JOIN categories c ON c.id = pc.category_id
 WHERE pv.id = @variant_id;

SELECT @order_id AS order_id, @order_item_id AS order_item_id;
```

Optional review fixture for preserving reviews:

```sql
SET @review_id = CONCAT('qa_rev_', LEFT(REPLACE(UUID(), '-', ''), 32));
INSERT INTO product_reviews (
  id, product_id, variant_id, user_id, reviewer_name, rating, title, comment, is_hidden, created_at
) VALUES (
  @review_id, @product_id, @variant_id, NULL, 'QA Reviewer', 5, 'QA review', 'Fixture review', 0, NOW()
);
SELECT @review_id AS review_id;
```

Switch an order to another status with:

```sql
UPDATE orders SET order_status = 'delivered', delivered_at = NOW() WHERE id = @order_id;
UPDATE orders SET order_status = 'cancelled', cancelled_at = NOW() WHERE id = @order_id;
```

To reset the fixture to the active state:

```sql
UPDATE orders SET order_status = 'pending', delivered_at = NULL, cancelled_at = NULL WHERE id = '<order-id>';
```

## 4. Run order and priority

If time is limited, use this order:

| Priority | Cases | Why |
| --- | --- | --- |
| P0 | PD-03, PD-04, VD-03, OP-02, CH-02 | The order gates and category-history promise are the core correctness checks. |
| P1 | PD-02, VD-01, OP-01, OP-05, OP-09, RG-01 | Destructive happy paths, shared photos and regeneration. |
| P2 | Remaining cases | Regression and defensive UI coverage. |

Use a fresh disposable product for each destructive case unless a case explicitly reuses one.

## 5. Product delete

### PD-01 — Product with no variants, happy path

- [ ] Open P2 in Product Studio and click **Delete product**.
- [ ] Preview opens on step 1 with zeros for variants, photos, cart, wishlist and reviews.
- [ ] **Continue** is enabled.
- [ ] Step 2 shows the acknowledgement checkbox. **Delete product** stays disabled until it is ticked.
- [ ] Confirm. A success toast appears and the manager returns to the products list.
- [ ] P2 is gone from the manager list and the database. Its public URL no longer resolves; a variant-less product may already have had no buyable version.
- [ ] `SELECT COUNT(*) FROM products WHERE id = '<p2-id>';` returns 0.

### PD-02 — Product with variants, images, reviews and catalog rows

- [ ] Open P1, click **Delete product**.
- [ ] Preview counts match the fixture: variants, deleted photos, cart rows, wishlist saves, reviews and review photos.
- [ ] The review metric is labeled **Reviews** for a product delete (not **Reviews unlinked**).
- [ ] Confirm and wait for the success toast.
- [ ] P1, all its variants, product images, variant image links and review photos are gone from the manager UI and database.
- [ ] The variant originals are gone from ImageKit; opening a saved original URL returns not found.
- [ ] Cart and wishlist entries for P1 variants are gone for the customer.
- [ ] No orphan rows remain in `imagekit_files` for the deleted product, its variants or its reviews.

### PD-03 — Active order blocks product delete

- [ ] Seed a `pending` order against one P1 variant (Section 3.3).
- [ ] Open P1's delete preview.
- [ ] An amber **Deletion is blocked** notice appears; **Continue** is disabled.
- [ ] The reason mentions order items that are not delivered/cancelled.
- [ ] From DevTools, repeat the DELETE request. It returns HTTP **409** with `code: PRODUCT_HAS_ACTIVE_ORDERS` and the current impact.
- [ ] Set the order to `shipped`. Refresh the preview; it is still blocked.
- [ ] Set the order to `delivered`. Refresh the preview; **Continue** is enabled.
- [ ] Delete P1; it succeeds.
- [ ] The order row still exists. Its line still has the original `product_id`, but `variant_id` is now `NULL`.
- [ ] The line's product name, variant name, SKU, price and quantity are unchanged.
- [ ] `order_item_categories` rows for that line still exist.

### PD-04 — Cancelled-only order allows delete

- [ ] Seed a separate order against a fresh product and set it to `cancelled`.
- [ ] The product delete preview is not blocked and the delete succeeds.
- [ ] The cancelled line remains in `order_items` with `variant_id = NULL`.
- [ ] The cancelled order is still excluded from dashboard revenue.

### PD-05 — Product-scoped gate works with a null variant id

- [ ] Seed a `pending` order, then set its `order_items.variant_id = NULL` manually (the product id must remain).
- [ ] Open the product delete preview.
- [ ] It is still blocked; the product-scoped `product_id` check must catch it.

### PD-06 — Cancel and reopen

- [ ] Open a preview, go to step 2, tick the box, then press **Back** and **Cancel**.
- [ ] Nothing is deleted.
- [ ] Reopen the preview. It starts again at step 1 with the acknowledgement cleared.

### PD-07 — API authorization

- [ ] Call `DELETE /api/manager/product-studio/<id>` with no session: expect **401**.
- [ ] Call it with a customer session: expect **403**.
- [ ] Call it with a manager session and no active orders: expect **200** and the JSON `ok`, `message`, `deleted` fields.

## 6. Variant delete

### VD-01 — Shared photo, cart and wishlist

Use P3 (V1 owns the photo, V2 borrows it only).

- [ ] Add V1 to a customer cart and wishlist.
- [ ] Open V1 and click **Delete variant**.
- [ ] Preview shows one variant, V1's own photos, the shared-image links and the cart/wishlist counts.
- [ ] Confirm. The manager returns to P3's product page.
- [ ] V1 is gone from the variants list.
- [ ] V1's original is gone from ImageKit; V2's link to that original is gone from `imagekit_files`.
- [ ] V2 is now in the **Disabled** group (it has no photo left) and its status is `inactive`.
- [ ] V2's own row still exists; it was not deleted.
- [ ] The customer's cart/wishlist rows for V1 are gone.
- [ ] The order fixture is not needed for this case.

### VD-02 — Sibling keeps its own photo

- [ ] Repeat with a V2 that has its own photo **plus** a link to V1's photo.
- [ ] Delete V1.
- [ ] V2 stays active because it still has its own photo.
- [ ] The borrowed link is gone; V2's own original remains.

### VD-03 — Active order blocks variant delete

- [ ] Seed a `pending` order against V1.
- [ ] Open V1's delete preview; **Continue** is disabled and the order count is shown.
- [ ] Direct `DELETE /api/manager/product-studio/<product>/variants/<variant>` returns **409** with `code: VARIANT_HAS_ACTIVE_ORDERS`.
- [ ] Set the order to `delivered`; refresh; delete is allowed.
- [ ] V1 is removed, the order line keeps `product_id`, `variant_id` becomes `NULL`, and the snapshot rows remain.
- [ ] If V2 borrowed only V1's photos, V2 is auto-disabled; that is expected, not an order-gate failure.

### VD-04 — Reviews are preserved

- [ ] Add an approved review to V1 (or use the review fixture).
- [ ] Open V1's delete preview; preserved reviews are labeled **Reviews unlinked**.
- [ ] Delete V1 with no active order.
- [ ] `product_reviews.variant_id` for that review is now `NULL`.
- [ ] The product detail page still shows the review in its count and list.
- [ ] The public product review count is unchanged.
- [ ] If the review had a photo, it still exists in ImageKit; review photos live under the review, not the variant.

### VD-05 — Remaining and last variants

- [ ] Delete V4 (no order) and confirm the other variants stay untouched.
- [ ] On a separate product with one variant and no orders, delete that last variant.
- [ ] The product remains, but its variants list is empty; the public page does not offer a purchasable version.

## 7. Option and value retirement

Use a fresh P3 copy for each destructive option case because the first save changes the option set.

### OP-01 — Remove a value with no orders

- [ ] Open **Edit product** for P3.
- [ ] Add V3 (a Blue variant) to a customer cart and wishlist.
- [ ] Unselect Blue under Colour (or unselect the Size value that makes a chosen variant incomplete).
- [ ] Click **Save changes**.
- [ ] The impact dialog appears **before** the write. It lists the removed choice and the affected variants with action **Delete**.
- [ ] Continue, tick the acknowledgement and click **Retire variants**.
- [ ] The Blue variants are gone; their cart/wishlist rows, image links and own originals are gone.
- [ ] The `product_option_values` row is gone (no variant still links it); the global option value remains.
- [ ] The product page and public page show the new option set only.

### OP-02 — Remove a value used by an active-order variant

- [ ] Seed a `pending` order against V3.
- [ ] Add V3 to a customer cart and wishlist; optionally add a review to it.
- [ ] Remove Blue and click **Save changes**.
- [ ] The dialog shows V3 with action **Disable** and a non-zero active-order count.
- [ ] The review metric is labeled **Reviews unlinked** for an option change.
- [ ] On step 2, the summary says **1 variant** is removed (V4) and adds the sentence that **1 variant with an in-progress order is only disabled** (V3).
- [ ] Continue, acknowledge and click **Retire variants**.
- [ ] The variant row remains, with status `inactive`; the order line is untouched.
- [ ] If V3 had a review, it stays linked.
- [ ] V3's cart/wishlist rows remain because it was disabled, not deleted.
- [ ] The product option value is now `inactive` rather than deleted, because the disabled variant still references it.
- [ ] SQL: `SELECT pov.status FROM product_option_values pov JOIN product_options po ON po.id = pov.option_id WHERE po.product_id = '<product-id>' AND pov.value = 'Blue';` returns `inactive`.

### OP-03 — Finished-order variant is deleted

- [ ] Seed a `delivered` order against V3.
- [ ] Remove Blue and click **Save changes**.
- [ ] The dialog shows action **Delete**, not Disable.
- [ ] Continue, acknowledge and click **Retire variants**.
- [ ] The variant is deleted; its order line keeps `product_id`, gets `variant_id = NULL`, and its category snapshot remains.
- [ ] If V3 had a review, it moves to `variant_id = NULL` and remains visible on the product page.

### OP-04 — Add an option

- [ ] On a fresh product with only Colour, add Size and two values.
- [ ] Save. The dialog must list every old Colour-only variant as affected.
- [ ] Confirm. The old combinations are retired (deleted when no active order, disabled when one exists).
- [ ] Regenerate variants. The new Colour × Size combinations are created inactive; the public page does not sell an old incomplete combination.

### OP-05 — Auto-disable a photo-less sibling

- [ ] Use P3: V1 owns a photo and V2 borrows only that photo.
- [ ] Remove **Size S** (not Colour Red). This retires V1 Red/S and V3 Blue/S, while V2 Red/M survives but loses its only (borrowed) photo.
- [ ] The preview shows one auto-disabled variant and the amber note about borrowed photos.
- [ ] Save.
- [ ] V1 is deleted, V2 is `inactive` and has zero image rows.
- [ ] If V2 also had its own photo, it must stay active and the auto-disable note must be absent.

### OP-06 — Direct PUT confirmation guard

Do this on a fresh disposable product because the successful call changes the options.

- [ ] Make a normal no-option-change save once and copy the full PUT body from DevTools → Network.
- [ ] Change its `options` to drop Blue from `valueIds` **and** from the matching `values` array, remove `confirmVariantRemoval`, and send it with `fetch` from the page console.
- [ ] Expect **409** with `code: VARIANT_REMOVAL_CONFIRMATION_REQUIRED` and the impact.
- [ ] Add `confirmVariantRemoval: true` and resend; it succeeds.
- [ ] The affected variant is disabled (active order) or deleted (no active order), matching the impact.

### OP-07 — No option change means no dialog

- [ ] Edit only the name or description.
- [ ] Save. No impact dialog appears; the write happens directly.

### OP-08 — Cancel the option dialog

- [ ] Make an option change that retires a variant.
- [ ] At the preview, press **Cancel**.
- [ ] Nothing is written. Reload the page; the old option set and the old variant still exist.

### OP-09 — Remove an entire option

Use a fresh P3 copy with no orders.

- [ ] On **Edit product**, remove the Size option entirely (not just one value).
- [ ] Click **Save changes**. The preview lists both Size values and every affected variant.
- [ ] Continue, acknowledge and click **Retire variants**.
- [ ] All four variants are deleted; the Size option and its values are gone; the Colour option and values remain.
- [ ] Generate variants. You get one variant per Colour value, all inactive.
- [ ] Repeat on a copy where one Size variant has a pending order: that variant is disabled; its Size value and the Size option are inactive (an unreferenced other value may be deleted); the order line remains.

### OP-10 — Add a value to an existing option

Create a new global value first if the UI only offers existing ones.

- [ ] On a fresh P3 copy, add Green to Colour; keep Red and Blue selected.
- [ ] Click **Save changes**. Existing variants are not retired, so there is no destructive preview; a zero-impact preview may close automatically.
- [ ] The existing variants and their photos/orders are untouched.
- [ ] Generate variants. Green × S and Green × M are created inactive; existing combinations are skipped.

## 8. Regeneration and storefront filtering

### RG-01 — Regenerate a deleted combination

Use a fresh P3 copy, not the one used by VD-05 or the option tests.

- [ ] Delete V4 alone (no order).
- [ ] Open the generator and run **Generate all**.
- [ ] The deleted combination is created again as a new inactive variant.
- [ ] Existing combinations are skipped, not duplicated.

### RG-02 — Regenerate selected combinations

- [ ] If the generator offers selected mode, pick just one missing combination.
- [ ] Only that combination is created; existing variants are untouched.

### RG-03 — Outdated variant is hidden (optional data-drift test)

This is a defensive test because the normal save now retires incomplete variants.

- [ ] On a disposable product with at least one other complete active variant, temporarily delete one `variant_option_values` link from an **active** variant in the database.
- [ ] Reload the manager product page. The variant moves to the **Outdated** group with the **Outdated** badge.
- [ ] Open the public product page. That combination is not offered and cannot be selected.
- [ ] Restore the link, reload, and confirm the variant returns to **Active**.

## 9. Category and order history

### CH-01 — Snapshot exists

Run after the Section 3.3 fixture:

```sql
SELECT oi.id, oi.product_id, oi.variant_id, oi.product_name, oi.total
  FROM order_items oi WHERE oi.id = '<order-item-id>';

SELECT oic.category_name, oic.category_slug
  FROM order_item_categories oic WHERE oic.order_item_id = '<order-item-id>';
```

Expected: one snapshot row per product category, with the category name and slug captured.

### CH-02 — Finished order survives product delete

- [ ] Note the category revenue on `/admin/dashboard` before the delete.
- [ ] Set the fixture order to `delivered`.
- [ ] Delete the product (allowed).
- [ ] Reload `/admin/dashboard`.
- [ ] The category revenue and order count for that order are unchanged.
- [ ] The order and its category snapshot still exist; only the catalog rows are gone.

### CH-03 — Variant deletion does not erase product sales history

- [ ] Delete the ordered variant after the order is delivered.
- [ ] The order line keeps `product_id` and `variant_id` becomes `NULL`.
- [ ] Product-level order stats and top-products reporting still count the line.

### CH-04 — Cancelled order is excluded

- [ ] Set a fixture order to `cancelled`.
- [ ] It does not add category revenue on the dashboard.
- [ ] It does not block product or variant deletion.

### SQL checks used above

```sql
-- Image rows owned by a variant, and links held by it
SELECT id, entity_id, file_id, source_image_id
  FROM imagekit_files
 WHERE entity_type = 'product_variant'
   AND file_purpose = 'product_variant_image'
   AND (entity_id = '<variant-id>' OR source_image_id IN (
         SELECT id FROM imagekit_files
          WHERE entity_type = 'product_variant' AND entity_id = '<variant-id>'
            AND source_image_id IS NULL
       ));

-- A preserved review after variant delete
SELECT id, product_id, variant_id
  FROM product_reviews
 WHERE id = '<review-id>';          -- variant_id must be NULL

-- Order line after delete
SELECT order_id, product_id, variant_id, product_name, variant_name, sku, total
  FROM order_items
 WHERE id = '<order-item-id>';     -- product_id stays, variant_id becomes NULL

-- Product children after product delete
SELECT
  (SELECT COUNT(*) FROM product_variants WHERE product_id = '<product-id>') AS variants,
  (SELECT COUNT(*) FROM product_categories WHERE product_id = '<product-id>') AS categories,
  (SELECT COUNT(*) FROM imagekit_files
    WHERE entity_type = 'product' AND entity_id = '<product-id>') AS product_images;
```

## 10. Regression smoke pass

- [ ] Product edit with no option change still saves and shows no dialog.
- [ ] Product disable still asks its old confirmation and refuses while any variant has any order row (this existing rule is intentionally stricter than hard delete).
- [ ] Variant disable still refuses when the variant appears in any order and still removes photos when allowed.
- [ ] Cart add/update/remove still works for a normal active variant.
- [ ] Wishlist save/remove/move-to-cart still works.
- [ ] Public product page still chooses a complete active variant by default.
- [ ] Manager product list still groups active and disabled products.
- [ ] Hindi locale: open the delete dialog and switch a static label; product/variant names and counts remain untranslated data as intended.
- [ ] `npm run build`, `npx tsc --noEmit`, eslint on touched files and `npm run i18n:check` pass.

## 11. Known accepted behaviour (do not raise as a defect)

- Preview and execution can race. A cart row or order added between the preview and the confirm is re-planned by the server; the counts on screen may be stale.
- Product delete is blocked by any linked order that is not `delivered`/`cancelled`. Finished order lines are kept as snapshots.
- Variant delete is blocked only by an active order for that variant. Another variant's order does not block it.
- Option retirement deletes stale variants with no active order and disables stale variants that have an active order. It never deletes the order line.
- Reviews are kept for variant/option retirement (`variant_id = NULL`) and removed only when the whole product is deleted.
- `order_item_categories` intentionally has no foreign key to `categories`; it must remain after a category is renamed or deleted.
- Auto-disable applies only to active siblings that are left with zero image rows after their borrowed originals are removed.
- ImageKit folder removal is best-effort; a successful DB delete must not fail because an empty folder remains.
- The admin Reviews page is grouped by existing variant, so a preserved review with `variant_id = NULL` may not appear there. The product detail page does list it; this is a known follow-up, not a blocker for this run.

## 12. Cleanup

```sql
DELETE FROM order_item_categories WHERE order_item_id = '<order-item-id>';
DELETE FROM order_items WHERE id = '<order-item-id>';
DELETE FROM orders WHERE id = '<order-id>';
DELETE FROM product_reviews WHERE id = '<review-id>';
```

Remove disposable products through the UI, then restore any snapshot or ImageKit folder you backed up. Do not restore the database over unrelated local changes.

## 13. Sign-off

Record for every case: test id, build/commit, environment, fixture ids, expected result, actual result, screenshot/network response, and pass/fail. A failed active-order gate or a lost category snapshot is a blocker; cosmetic label issues are not.