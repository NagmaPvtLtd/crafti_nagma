# Manual QA — Order Personalization & Extra Charges

**What this covers:** variant-level personalization settings, the public product page personalization modal, cart persistence/replacement, checkout snapshots, manager personalization decisions (accept/reject/pending), one-time extra charges, the changed Razorpay fee base, invoices/PDF, admin payments and refunds.

**Migrations (run automatically at boot, one statement each):**

- `20261221162140974_drop_product_personalizations.sql`
- `20261221162140975_variant_personalization_enabled.sql`
- `20261221162140976_variant_personalization_text_enabled.sql`
- `20261221162140977_variant_personalization_date_enabled.sql`
- `20261221162140978_variant_personalization_required.sql`
- `20261221162140979_order_item_extra_charges.sql`
- `20261221171153304_order_item_personalization_status.sql`
- `20261221171153305_backfill_order_item_personalization_status.sql`

> Use staging/disposable data for this checklist. Orders and payments created here are real database rows; clean them up at the end.

## 1. What is covered

- Variant edit page: Personalization section (enable switch, Text/Date styles, Required Yes/No).
- Public product page: **Personalize your Product!** block, modal, draft/tick memory, required gating, collection-card redirect, wishlist rejection.
- Cart: line personalization card, same-variant re-add replacement, cart fee quote with the new base.
- Checkout: personalization snapshot on `order_items`, required/invalid re-validation at placement, new fee base.
- Manager pending order: tick, cross and rupee buttons beside the personalization card, accepted/pending/rejected status badges on all order cards, extra-charge modal (0–₹1,00,000, 2 decimals, one-time per line, not multiplied by quantity), green `+₹XX.XX` line, recalculation after quantity edit/item removal/rejection.
- Invoice popup (shopper + manager), invoice PDF, admin payments dialog: **Extra Charges (Personalization)** row only when total extras > 0.
- Refunds: extra charges included through `total_before_fee`.
- API validation, authorization and regression checks.

## 2. Safety and access

- [ ] Work on a staging branch/database, never production.
- [ ] Have three sessions ready: manager, admin (or super admin), customer with a complete checkout profile.
- [ ] Keep browser DevTools open on the Network tab.
- [ ] Note all ids you create (`product_id`, variant ids, `order_id`, `order_item_id`).

## 3. Preconditions

### 3.1 Verify the migrations

```sql
SHOW TABLES LIKE 'product_personalizations';          -- expect 0 rows (table dropped)
SHOW COLUMNS FROM product_variants LIKE 'personalization%';
SHOW COLUMNS FROM order_items LIKE 'extra_charges';
SHOW COLUMNS FROM cart_items LIKE 'personalization_data';
SHOW COLUMNS FROM order_items LIKE 'personalization_data';
SHOW COLUMNS FROM order_items LIKE 'personalization_status';
```

Expected:

- `product_personalizations` does not exist.
- `product_variants` has `personalization_enabled`, `personalization_text_enabled`, `personalization_date_enabled`, `personalization_required` (all `tinyint(1)`, default 0).
- `order_items.extra_charges` is `decimal(10,2) NOT NULL DEFAULT 0.00` and sits after `price`.
- `order_items.personalization_status` is `enum('pending','accepted','rejected') NOT NULL DEFAULT 'pending'` and sits after `personalization_data`. Existing rows with `extra_charges > 0` are backfilled to `accepted`.
- `personalization_data` exists on both `cart_items` and `order_items`.

If any check fails, stop and apply migrations first.

### 3.2 Test fixtures

Create through the manager UI unless noted. Write down every id.

**Product P1 — personalization matrix**

One base product with one option (e.g. Colour = Red, Blue, Green, Yellow, White) and five active variants, each with the required name, descriptions and a photo:

| Variant   | Settings                                        |
| --------- | ----------------------------------------------- |
| V1 Red    | Personalization on, Text only, Required = No    |
| V2 Blue   | Personalization on, Date only, Required = Yes   |
| V3 Green  | Personalization on, Text + Date, Required = Yes |
| V4 Yellow | Personalization on, Text + Date, Required = No  |
| V5 White  | Personalization off                             |

**Product P2 — quick-add product**

- At least two active variants: Q1 with personalization on + Required = Yes, Q2 with personalization off. Both show on collection cards.

**Customer C1**

- Signed in, first/last name, phone, address, city, state, postal code filled so checkout passes.
- Saved UPI ID exists (for the refund cases).
- `BACKEND_PLACE_ORDER` toggle is on.

### 3.3 Expected math reference

`items_sub_total` is goods only. `extra_charges` is a one-time charge per line.
`total_before_fee = items_sub_total + delivery_charges - discount + extra_charges`.
`razorpay_fee = 2% × total_before_fee × 1.18` (18% GST on the fee), rounded to 2 decimals.
`grand_total_fee_included = total_before_fee + razorpay_fee`.

- **Cart quote example:** subtotal ₹1,000 + delivery ₹100 → `totalBeforeFee = 1100`, fee = `1100 × 0.02 × 1.18 = 25.96`, Grand Total `1125.96`.
- **Order example:** price ₹1,000 × qty 2 = ₹2,000, delivery ₹100, extra charge ₹150 → `items_sub_total = 2000.00`, `total_before_fee = 2250.00`, fee = `2250 × 0.02 × 1.18 = 53.10`, grand total = `2303.10`.
- After changing quantity 2 → 3: line total ₹3,000, extra stays ₹150 → `total_before_fee = 3250.00`, fee = `76.70`, grand total = `3326.70`.
- After setting extra charge to 0: `total_before_fee = 2100.00`, fee = `49.56`, grand total = `2149.56`.

## 4. Run order and priority

| Priority | Cases                                                                                                                          | Why                                                                                                                |
| -------- | ------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------ |
| P0       | VP-02, VP-05, PP-06, PP-07, CT-03, CT-04, OR-01, EX-02, EX-04, EX-06, EX-11, INV-01, INV-04, RF-01                             | Core personalization gating, totals/fee math, one-time charge, reject clearing the charge, and refund correctness. |
| P1       | VP-01, VP-03, VP-04, VP-06, PP-05, PP-08, CT-05, CT-06, EX-01, EX-05, EX-07, EX-08, EX-09, EX-10, EX-12, EX-13, INV-02, INV-03 | Happy paths, draft UX, accept/reject status, validation and displays.                                              |
| P2       | Remaining cases                                                                                                                | Edge validation, regression, localization.                                                                         |

## 5. Variant personalization editor

### VP-01 — Default state and section placement

- [ ] Open variant V5 in Product Studio. The **Personalization** section is at the end of the form, after Featured/Main showcase.
- [ ] The switch is off and no Text/Date/Required controls are visible.
- [ ] `SELECT personalization_enabled, personalization_text_enabled, personalization_date_enabled, personalization_required FROM product_variants WHERE id = '<v5-id>';` returns `0, 0, 0, 0`.

### VP-02 — Enable switch validation

- [ ] Open V1, turn the Personalization switch on. Text, Date checkboxes and Required Yes/No appear; Required starts at No.
- [ ] Without ticking Text or Date, click **Save variant**. An error mentions picking at least one personalization style; no request is needed and nothing changes.
- [ ] From DevTools, PUT the variant with `personalizationEnabled: true`, `personalizationTextEnabled: false`, `personalizationDateEnabled: false` → HTTP **400** validation details for that field.
- [ ] Turn the switch off again. Text/Date/Required reset and saving stores `0, 0, 0, 0`.

### VP-03 — Text only, optional

- [ ] Enable Personalization, tick **Text**, set Required = **No**, save. Success toast appears.
- [ ] Reload the variant page: switch on, Text ticked, Date unticked, Required No.
- [ ] Database shows `1, 1, 0, 0`.

### VP-04 — Date only

- [ ] Configure V2: enable Personalization, tick **Date** only, Required = **Yes**, save.
- [ ] Reload: settings persist; database shows `1, 0, 1, 1`.
- [ ] Open a variant with Date only and pick a date far in the past and another far in the future on the product page later — both are allowed.

### VP-05 — Both styles + required

- [ ] Configure V3: enable Personalization, tick **Text** and **Date**, Required = **Yes**, save.
- [ ] Reload: both checkboxes stay ticked and Required is Yes; database shows `1, 1, 1, 1`.
- [ ] Save the variant again without changes and confirm unrelated fields (price, stock, photos, tags) are unchanged.

### VP-06 — Disabling clears dependent flags

- [ ] On V3, turn the switch off and save.
- [ ] Database shows `0, 0, 0, 0` (not `0, 1, 1, 1`).
- [ ] Re-enable V3 back to Text + Date + Required = Yes for later cases.

### VP-07 — Old table and deletion preview cleanup

- [ ] Open a product's delete preview (`DeletionImpactDialog`). The **Catalog links** text lists categories, tags, features, care instructions and gift notes only — no "personalizations" count or wording.
- [ ] Confirm `SHOW TABLES LIKE 'product_personalizations';` returns no rows.
- [ ] Confirm the deletion preview still loads for a product that had variants with personalization on.

## 6. Public product page, modal and quick add

### PP-01 — Personalization off hides the block

- [ ] Open V5 on the public product page. No **Personalize your Product!** block appears; Add to Cart adds normally with no modal.

### PP-02 — Optional personalization block and empty save

- [ ] Select V1 (Text only, optional). The **Personalize your Product!** block appears directly above the Add to Cart row, with a Palette icon on the left and no green tick.
- [ ] Click the block. The modal opens with **Save customization** and **Cancel**; no Required badge appears.
- [ ] Save without typing anything. The modal closes and no green tick appears.
- [ ] Add to Cart succeeds without opening the modal again; the cart line has no personalization card.

### PP-03 — Text limit and trimming

- [ ] Open V1's modal, type text with leading/trailing spaces and exactly 500 characters. The counter shows `500/500`; the textarea does not accept more characters.
- [ ] Save; the green tick appears on the block.
- [ ] Add to Cart. Inspect the request payload and cart/order data: the text is trimmed and stored in `personalization_data` as `{ "text": "...", "date": null }` (newlines preserved, only outer whitespace trimmed).
- [ ] From DevTools, POST `/api/user/cart/items` for V1 with `personalization: { text: "<501 chars>" }` → HTTP **400** (`PERSONALIZATION_INVALID`).

### PP-04 — Date and time capture

- [ ] Select V2 (Date only, required). Open the modal; the Required badge is visible.
- [ ] Pick a local date and time (e.g. 2027-01-15 18:30). Save; the green tick appears.
- [ ] Add to Cart after saving (see PP-06 flow). In the request payload `personalization.date` is an ISO UTC string matching the chosen local time for the browser timezone.
- [ ] In the cart/order card the date renders back in the shopper's local time format (e.g. `Jan 15, 2027, 06:30 PM`).
- [ ] Repeat with a past date; it is accepted (any date is allowed).

### PP-05 — Draft memory, per-variant isolation and refresh loss

- [ ] On V1 save text `A`; on V4 (Text + Date, optional) save text `B` and a date.
- [ ] Switch back to V1: the green tick is shown; open the modal and `A` is prefilled.
- [ ] Switch to V4: its own text `B` and date are still saved. Switch to V2: no tick yet.
- [ ] Refresh the page (F5) on V1: the green tick and draft are gone (drafts are in-memory only). Repeat for V4; same result.

### PP-06 — Required gate opens the modal

- [ ] Select V2 (Date only, required) with no saved draft. Click **Add to Cart**.
- [ ] No POST is sent and the personalization modal opens automatically; Required badge and "Enter personalization" text are shown.
- [ ] Click **Save customization** without a date: an inline error appears; the modal stays open.
- [ ] Pick a date and save: the modal closes and the block shows the green tick.
- [ ] Confirm no cart add happened yet (cart badge unchanged, no POST in Network).
- [ ] Click **Add to Cart** again: the POST includes `personalization.date`, succeeds, and the green tick and draft disappear for V2.
- [ ] Click **Add to Cart** once more: the modal opens again (draft was cleared after the successful add).

### PP-07 — Both styles + required accepts either value

- [ ] Select V3 (Text + Date, Required = Yes).
- [ ] Add to Cart with no draft → modal opens automatically.
- [ ] Save with only text filled → succeeds; green tick appears; Add to Cart succeeds.
- [ ] Repeat for a new add: save with only the date filled → succeeds and adds.
- [ ] Save with both filled → succeeds and adds.
- [ ] Save with both empty → inline error, modal stays open.

### PP-08 — Modal close paths and optional draft clearing

- [ ] Open V4's modal, type something, then close with **Cancel**, the **X**, a backdrop click, and the **Escape** key. Each closes the modal without saving that unsaved text.
- [ ] Reopen: the previously saved draft (if any) is prefilled.
- [ ] On optional V4, clear both inputs and save: the green tick disappears and Add to Cart sends no personalization field.

### PP-09 — Inactive/sold-out behaviour

- [ ] Mark V1 out of stock (stock 0 or hide stock). On its product page the buy row is disabled; if the block is still visible, it does not allow an add. No cart line can be created via UI.
- [ ] Disable a variant with personalization on: it is not offered on the public page.

### PP-10 — Collection-card quick add

- [ ] On `/collections` (or a category page), use the card's **Add** button on product P2 where the buyable default is Q2 (personalization off): the item adds immediately with no personalization.
- [ ] Make Q1 the buyable default (`?buyable=1` picks the first-value variant, or test on a product whose first variant is Q1). Click the card's **Add** button: a toast says to personalize on the product page and the browser opens the product page with Q1 selected; no cart POST succeeds.
- [ ] If Q1 cannot be made the default through data, verify the same by selecting Q1's card when it is the only buyable variant.

## 7. Cart

### CT-01 — Personalization card on the cart line

- [ ] Add V1 with text and V4 with text + date to customer C1's cart.
- [ ] On `/cart`, each personalized line shows the **Personalization** card below the item details with its text and/or formatted date-time.
- [ ] V5 (personalization off) and V2 without personalization (if added optional) show no card.

### CT-02 — Same variant re-add replaces personalization

- [ ] Add V4 to the cart with text `First` and qty 1.
- [ ] Return to the product page, save a new draft `Second` (and a different date), and Add to Cart again.
- [ ] On `/cart`, V4 is still one line; quantity is now 2; the card shows `Second` and the new date only. `First` is gone.
- [ ] Inspect `cart_items.personalization_data` for that row; it holds only the new value.

### CT-03 — Direct API validation on add

Use DevTools `fetch` with C1's session while V3 is Text + Date + Required:

- [ ] POST `{ variantId: '<v3>', quantity: 1 }` → **400** `code: PERSONALIZATION_REQUIRED`.
- [ ] POST with `personalization: { text: "   ", date: null }` → **400** `PERSONALIZATION_REQUIRED`.
- [ ] POST V1 (Text only) with `personalization: { text: "ok", date: "2027-01-01T10:00:00.000Z" }` → **400** `PERSONALIZATION_INVALID` (date style not enabled).
- [ ] POST V2 (Date only) with `personalization: { text: "not allowed" }` → **400** `PERSONALIZATION_INVALID`.
- [ ] POST V5 (personalization off) with any personalization → **400** `PERSONALIZATION_INVALID`.
- [ ] POST V2 with `personalization: { date: "not-a-date" }` → **400** `PERSONALIZATION_INVALID`.
- [ ] In every rejection the cart is unchanged (no line created/incremented).

### CT-04 — Optional variant accepts empty personalization

- [ ] POST V1 with no `personalization` key and with `personalization: null` → both succeed with a line that has `personalizationData: null`.

### CT-05 — Wishlist move-to-cart

- [ ] Save V3 (required) and V1 (optional) to C1's wishlist.
- [ ] Move V3 to cart: HTTP **400** `PERSONALIZATION_REQUIRED`; toast/error shows the message; nothing is added and the wishlist row stays.
- [ ] Move V1 to cart: succeeds; the cart line has no personalization card (wishlist has no input for it).
- [ ] Move V3 again from the product page after personalizing; the normal cart add works. (Remove the earlier cart line if needed.)

### CT-06 — Cart fee quote uses the pre-fee total

- [ ] With a cart containing only V5 (price ₹1,000, qty 1) and a variant delivery charge of ₹100, reload `/cart` with Network open.
- [ ] `POST /api/user/checkout/razorpay-fee` request body is `{ "totalBeforeFee": 1100 }`; response is `{ ok: true, totalBeforeFee: 1100, razorpay_fee: 25.96 }`.
- [ ] The summary shows Subtotal ₹1,000, Delivery ₹100, Razorpay fee ₹25.96, Grand Total ₹1,125.96.
- [ ] Change quantity to 2 and add a second variant with a lower delivery charge: delivery remains the highest single charge; the fee request body updates to the new subtotal + delivery, and the fee matches `2% × base × 1.18`.

### CT-07 — Login round-trip on a required variant

- [ ] Signed out, open V2 (required) on the product page, pick a date and save the draft, then click Add to Cart → redirected to login.
- [ ] Sign in. The page auto-adds via the `addCart` URL params without personalization; the server rejects with `PERSONALIZATION_REQUIRED`, the error toast appears, and no line is added. The URL params are cleaned.
- [ ] The user can reopen **Personalize your Product!**, save, and add normally.

## 8. Order placement and snapshots

### OR-01 — Place an order with personalized lines

- [ ] Cart: V1 (qty 2, price e.g. ₹1,000, text `A`), V3 (qty 1, text + date), and V5 (qty 1, non-personalized). Delivery charge on the highest variant is ₹100.
- [ ] Complete checkout from `/cart` (confirm address → place order).
- [ ] Order placement succeeds; cart is cleared.
- [ ] Inspect the row:

```sql
SELECT id, order_number, items_sub_total, delivery_charges, discount,
       razorpay_fee, total_before_fee, grand_total_fee_included
  FROM orders WHERE id = '<order-id>';

SELECT id, sku, price, quantity, total, extra_charges, personalization_data
  FROM order_items WHERE order_id = '<order-id>';
```

- [ ] `extra_charges` is `0.00` on every new line.
- [ ] `personalization_data` matches the cart values for V1/V3 and is `NULL` for V5 (no personalization).
- [ ] `razorpay_fee` uses `total_before_fee` as its base (for goods ₹3,000 + delivery ₹100, fee = `3100 × 0.02 × 1.18 = 73.16`; grand total `3173.16`).
- [ ] On `/dashboard/orders`, the item lines show the personalization cards; there is no green `+₹` line yet.

### OR-02 — Required changed after cart add

- [ ] Add V4 (Text + Date, optional) to the cart with no personalization.
- [ ] As manager, change V4 to Required = Yes and save (no styles changed).
- [ ] As C1, click Place order. HTTP **409** `PERSONALIZATION_REQUIRED`; the error names the product; the cart still holds the line; no order is created.
- [ ] Set V4 back to Required = No (for later tests) or remove the line.

### OR-03 — Disabled after cart add

- [ ] Add V1 to the cart with text.
- [ ] As manager, turn V1's personalization off and save (or use SQL on staging to set the flags to 0 while the cart line has data).
- [ ] Place order → HTTP **409** `PERSONALIZATION_INVALID`; cart stays; no order.
- [ ] Restore V1's settings (Text only, optional) and remove/re-add the line if needed.

### OR-04 — Multiple same-variant order lines are not merged beyond cart rules

- [ ] Confirm that after re-adding the same variant, the order has one line for it with the final quantity and only the latest personalization snapshot (see CT-02).

## 9. Manager order card and extra charges

Use the order from OR-01 (status `pending`, unpaid).

### EX-01 — Controls and visibility

- [ ] On `/manager/orders`, the pending card lists each personalized line with its personalization card and a `Pending` badge.
- [ ] On lines WITH personalization (V1, V3), the card shows three buttons on the right: a tick, a cross, and a rupee icon. The tick and cross sit to the LEFT of the rupee icon. The non-personalized line (V5) shows no card and no buttons.
- [ ] No green `+₹` line exists yet on any item.
- [ ] Every manager order line shows **Product ID:** (the variant SKU), not `SKU:` — the same label as the shopper order card.
- [ ] Change the order status to `accepted` (or view a non-pending order): all three action buttons disappear, while the personalization card and status badge stay visible. Set it back to `pending` (allowed only while unpaid).
- [ ] Open `/manager/cancellation-refunds` for a refund-marked order with a personalized line: the personalization card and status badge show, but no tick, cross or rupee buttons appear (refund mode is read-only).

### EX-02 — Set an extra charge

- [ ] Click the rupee button on V1. The **Extra Personalization Charge** modal opens with the amount field and hint; the cancel button is shown.
- [ ] Enter `150` and click **Save charge** (or press Enter).
- [ ] Request: `PATCH /api/manager/orders/<order>/items/<item>/extra-charge` with `{ "extraCharge": 150 }`; response `ok: true`, `item.extraCharges: 150`, `item.personalizationStatus: "accepted"`, and an `order.invoice` with `extraCharges: 150`.
- [ ] The modal closes with a success toast. V1's row now shows `+₹150.00` in green below the price, its tick button is highlighted, and the card badge changes from `Pending` to `Accepted`.
- [ ] On `/dashboard/orders` for the same order, V1's card also shows the `Accepted` badge.
- [ ] Order card **Total amount** updates to `grand_total_fee_included` computed with the extra charge (OR-01 ₹3,000 + ₹100 delivery + ₹150 extra = ₹3,250 → fee `3250 × 0.02 × 1.18 = 76.70` → total `₹3,326.70`).
- [ ] Reopen the modal: it prefills `150`.

### EX-03 — Extra charge is one-time, not per piece

- [ ] On V1 (qty 2, extra ₹150), edit quantity to 3 and save. The line total becomes `price × 3`, the green line stays `+₹150.00` (not ₹450), and totals are recalculated (`total_before_fee` grows by one unit price only; fee and grand total follow the new base).
- [ ] Reopen the extra-charge modal: the value is still `150`.
- [ ] Set quantity back to 2 if you want to reuse the math example (`extra_charges` remains 150, order back to ₹3,326.70 total).

### EX-04 — 2 decimals and validation bounds

- [ ] Enter `99.99` → accepted; green line shows `+₹99.99`; database stores `99.99`.
- [ ] Enter `150` again for the rest of the cases.
- [ ] Client-side / API checks for invalid values:
  - `-1` → inline error (Enter an amount from 0 to 1,00,000 with at most 2 decimals); direct PATCH → **400**.
  - `100000.01` → inline error; direct PATCH → **400**.
  - `12.345` → direct PATCH → **400** (more than 2 decimals).
  - `"abc"` / empty body → direct PATCH → **400**.
  - `0` → valid (see EX-06).
  - `100000` → accepted (maximum) if you want to verify the ceiling; then set it back to 150.
- [ ] Emptying the input and saving is treated as `0` (removes the charge).

### EX-05 — Clearing the charge with 0

- [ ] Set V1's extra charge to `0` and save.
- [ ] Response has `item.extraCharges: 0` and `item.personalizationStatus: "pending"`; the card badge returns from `Accepted` to `Pending`.
- [ ] The green `+₹150.00` line disappears immediately.
- [ ] Order total drops to the no-extra value (`₹3,000 + ₹100 = ₹3,100` → fee `73.16` → grand `₹3,173.16`).
- [ ] Open the invoice popup (shopper or manager): the **Extra Charges (Personalization)** row is hidden.
- [ ] Database row shows `extra_charges = 0.00`, `personalization_status = 'pending'`.
- [ ] Set V1 back to `150` for the remaining cases (badge becomes `Accepted` again).

### EX-06 — Item removal and quantity edits keep totals consistent

- [ ] Remove a non-personalized line (or a line with its own extra charge) from the pending order. The order summary recalculates: `extra_charges` is the sum of the remaining lines only, delivery is the highest remaining variant charge, and the fee follows the new `total_before_fee`.
- [ ] Remove the personalized line with the extra charge (while another line remains): the green total disappears from the order card, totals drop by that line's goods total and its extra charge, and the invoice summary no longer includes it.
- [ ] Removing the last remaining line deletes the order completely (existing behaviour), and the manager returns to the list without a stale card.

### EX-07 — API guards

- [ ] Direct PATCH on a non-personalized line (V5) → **409** `code: ITEM_NOT_PERSONALIZED`.
- [ ] Direct PATCH on an item from a non-pending order (e.g. status `accepted`, `delivered`, `cancelled`, `rejected`) → **409** `code: ORDER_NOT_PENDING`.
- [ ] Direct PATCH with an unknown order id → **404** `NOT_FOUND`; unknown item id → **404** `ITEM_NOT_FOUND`.
- [ ] Direct PATCH as a signed-in customer → **403**; signed out → **401**.
- [ ] Direct PATCH with an item id that belongs to a different order → **404** `ITEM_NOT_FOUND`.

### EX-08 — Shopper order card

- [ ] On `/dashboard/orders` for the same order, each personalized line shows its personalization card and status badge under the details.
- [ ] The badge matches the manager card: `Pending` for V3, `Accepted` for V1 (extra ₹150).
- [ ] Lines with `extraCharges > 0` show `+₹150.00` in green under the `Qty × price` line; lines with 0 show nothing.
- [ ] The total amount matches the manager card and `grand_total_fee_included`.

### EX-09 — Default pending state and badge placement

- [ ] Create a fresh order with at least one personalized line. Before any manager action, the manager card, shopper card and (after a refund is marked) the cancellation-refund card show the `Pending` badge on that personalization card.
- [ ] Cart lines on `/cart` show the personalization card with no status badge.
- [ ] Non-personalized order lines (V5) show no personalization card and no badge.

### EX-10 — Tick accepts the personalization manually

- [ ] On a pending personalized line, make the status `Pending` first (save extra charge `0` if it was `Accepted`).
- [ ] With status `Pending` and extra charge `0`, click the tick. Request: `PATCH /api/manager/orders/<order>/items/<item>/personalization-status` with `{ "status": "accepted" }`; response has `item.personalizationStatus: "accepted"` and `item.extraCharges: 0`.
- [ ] The badge changes to `Accepted`, the tick is highlighted, and the total does not change (extra is still 0).
- [ ] Clicking the highlighted tick again does nothing (disabled). The cross stays clickable.
- [ ] Shopper card and refund card show `Accepted` for the same line after reload.

### EX-11 — Cross rejects and clears the charge

- [ ] Use a pending personalized line with extra charge `150` and status `Accepted` (e.g. V1 in the OR-01 order).
- [ ] Click the cross. Request: same endpoint with `{ "status": "rejected" }`; response has `item.personalizationStatus: "rejected"` and `item.extraCharges: 0`.
- [ ] The badge turns `Rejected`, the cross is highlighted, and the green `+₹150.00` line disappears.
- [ ] Order totals recalculate as if the extra were `0`: `total_before_fee` drops by 150, fee and grand total follow the new base (for the OR-01 without V1 extra: check the fee equals `2% × new total_before_fee × 1.18`).
- [ ] Invoice popup hides the Extra Charges row if no other line has an extra charge (or shows the remaining lines' sum only).
- [ ] `/dashboard/orders` and the cancellation-refund card show `Rejected` for that line; manager shows the same badge. Database row: `personalization_status = 'rejected'`, `extra_charges = 0.00`.
- [ ] Enter `150` again in the rupee modal → status returns to `Accepted`, green line and totals return.
- [ ] Clicking the highlighted cross again does nothing (disabled).

### EX-12 — Status endpoint guards

- [ ] Direct PATCH `personalization-status` with `{ "status": "pending" }` or `{ "status": "nope" }` → **400** validation details.
- [ ] Direct PATCH on a non-personalized line (V5) → **409** `ITEM_NOT_PERSONALIZED`.
- [ ] Direct PATCH on an item from a non-pending order → **409** `ORDER_NOT_PENDING`.
- [ ] Unknown order id → **404** `NOT_FOUND`; unknown item id or an item from another order → **404** `ITEM_NOT_FOUND`.
- [ ] Direct PATCH as a customer → **403**; signed out → **401**.

### EX-13 — Cannot accept an order with pending personalization

- [ ] Use a pending order with at least one personalized item whose status is `Pending` (for example, leave V3 pending).
- [ ] On `/manager/orders`, open **Change** on that order and click **Accepted**. The modal and a toast show: `This order has pending personalization. Accept or reject the personalization on every order item before accepting this order.`
- [ ] Direct request: `PATCH /api/manager/orders/<order>` with `{ "orderStatus": "accepted" }` → **409** `PENDING_PERSONALIZATION_EXISTS` with the same message. The card and database keep `order_status = 'pending'`; no status notification is sent.
- [ ] Accept or reject every pending personalized line. Non-personalized lines (V5) need no action.
- [ ] Click **Accepted** again → status changes to `accepted`, card updates and the success flow completes.
- [ ] Rejecting the order while a personalization is pending is still allowed; accepting it again later is blocked until the item is decided.

## 10. Invoices, PDF and admin payments

### INV-01 — Shared invoice popup

- [ ] With the pending order's V1 extra set to ₹150 and V3 extra set to e.g. ₹50 (total extras ₹200), open **Invoice** on the shopper card and on the manager card.
- [ ] Both popups list (in order): Subtotal, Delivery charges, Discount, **Extra Charges (Personalization)** `₹200.00`, Razorpay fee (incl. GST), Total.
- [ ] Total equals `grand_total_fee_included`; the fee equals 2% of `total_before_fee` × 1.18.
- [ ] Set every line's extra charge to 0 (or use an order with no extras): the Extra Charges row disappears from both popups; existing rows keep their order and totals.

### INV-02 — Admin payments dialog and API

- [ ] Pay the order (Pay Now) and wait until paid/invoice generated. Open `/admin/payments` and **View invoice** for that payment.
- [ ] The **Invoice breakdown** shows **Extra Charges (Personalization)** with the summed line extra charges (when > 0), before Razorpay fee and Order total.
- [ ] Network response of `GET /api/admin/payments`: `payments[].invoice.extraCharges` equals the sum of `order_items.extra_charges`; each `payments[].items[]` still has price/quantity/total only.
- [ ] For a paid order with no extra charges, the row is absent and `invoice.extraCharges` is 0.
- [ ] Admin payments summary `refundedAmount` (after RF-01) uses `orders.total_before_fee`, so extras are included and the Razorpay fee is excluded.

### INV-03 — Invoice PDF

- [ ] Download the invoice PDF for the paid order with extras > 0.
- [ ] The **ORDER SUMMARY** shows `Extra charges (personalization)` with the summed total, positioned before `Razorpay fee (incl. GST)`; `Total paid` matches `grand_total_fee_included`.
- [ ] The item table shows product/variant/SKU/price/qty/total only — no personalization text and no date-time anywhere in the PDF.
- [ ] Regenerate the invoice (manager refresh icon or `/api/manager/orders/<id>/invoice/refresh`) after paying: the new PDF still shows the extra-charges row (the order cannot be edited while non-pending).
- [ ] Paid order with no extra charges: the PDF row is absent (no ₹0.00 row).
- [ ] Optional backward-compat check: using a stored old snapshot JSON without `money.extraCharges` renders the PDF without the row and without crashing (treated as 0).

## 11. Refunds (extra charges included)

### RF-01 — Paid cancellation refund includes extra charges

- [ ] Use a paid order in `accepted` status with a personalized line carrying an extra charge of ₹150 and goods + delivery pre-fee total `X`.
- [ ] As C1, request cancellation from `/dashboard/orders` (UPI ID saved).
- [ ] As manager, approve with **Refund the user**. The order moves to the cancellation-refund page and `order_refunded = TRUE`.
- [ ] On `/manager/cancellation-refunds`, the card's refund amount equals `orders.total_before_fee` = `X + 150` (the Razorpay fee is excluded, the extra charge is included).
- [ ] The refund card shows the personalization card, its status badge and the green `+₹150.00` line; the tick, cross and rupee buttons are absent in refund mode.
- [ ] Mark the refund complete. The admin payments row becomes refunded, and the summary refunded amount equals `total_before_fee` values summed (extras included).

### RF-02 — Order without extras is unaffected

- [ ] Repeat with a paid personalized order whose extra charge is 0 (or an order with no personalization): refund amount equals `total_before_fee` with no extra component and no Extra Charges row in any invoice UI.

## 12. Regression, API and localization

### RG-01 — Existing flows still work

- [ ] Add V5 (personalization off) from the product page, collection card quick add and wishlist move-to-cart; all work as before.
- [ ] Cart quantity update/remove/clear, coupon notice, place order, Pay Now flows still work.
- [ ] Editing a variant without touching personalization (e.g. price or stock) keeps its personalization flags and database values unchanged.
- [ ] Variant deletion preview still loads; catalog text has no personalization count.
- [ ] Product delete with a variant that has personalization on works and leaves orders intact.
- [ ] Product page personalization block and every personalization card use the Palette icon (not Sparkles).
- [ ] Manager order cards (orders and refunds pages) label the line id as **Product ID:**, not `SKU:`.

### RG-02 — Authorization and data boundaries

- [ ] `POST /api/user/checkout/razorpay-fee` with `{ subtotal: 1000 }` (old body) → **400** `INVALID_TOTAL`; with `{ totalBeforeFee: 1100 }` → `razorpay_fee: 25.96`.
- [ ] Cart/order APIs return `personalizationData` only on the signed-in shopper's own cart/orders; another customer cannot see C1's data.
- [ ] Manager-only extra-charge and personalization-status endpoints are not reachable with a customer session (403) or without a session (401).

### RG-03 — Localization

- [ ] Switch to Hindi (`/hi`): variant Personalization section, product page personalization block + modal, manager tick/cross tooltips and extra-charge modal, personalization status badges (Pending/Accepted/Rejected), personalization card labels and `Extra Charges (Personalization)` labels on invoice popup are translated and do not show raw keys.
- [ ] Values (shopper text, formatted dates, SKU, product names) stay untranslated data.
- [ ] Switch back to English: all labels return and data is unchanged.

### RG-04 — Static checks (developer machine)

- [ ] `npx tsc --noEmit` passes.
- [ ] `npx eslint <touched files>` passes.
- [ ] `npm run i18n:check` passes (en/hi key parity).
- [ ] `npm run build` passes.

## 13. SQL checks used above

```sql
-- Variant settings
SELECT id, sku, personalization_enabled, personalization_text_enabled,
       personalization_date_enabled, personalization_required
  FROM product_variants WHERE id = '<variant-id>';

-- Cart line personalization
SELECT id, cart_id, variant_id, quantity, personalization_data
  FROM cart_items WHERE variant_id = '<variant-id>';

-- Order item snapshots, extras and personalization status
SELECT id, order_id, sku, price, extra_charges, quantity, total,
       personalization_data, personalization_status
  FROM order_items WHERE order_id = '<order-id>';

-- Backfill check: every charged line should be accepted
SELECT COUNT(*) AS bad_rows FROM order_items
 WHERE extra_charges > 0 AND personalization_status <> 'accepted';

-- Order totals
SELECT order_number, items_sub_total, delivery_charges, discount,
       razorpay_fee, total_before_fee, grand_total_fee_included,
       order_status, payment_status, order_refunded
  FROM orders WHERE id = '<order-id>';

-- Extras sum and formula verification (discount is normally 0)
SELECT o.items_sub_total, o.delivery_charges, o.discount,
       COALESCE(SUM(oi.extra_charges), 0) AS extra_charges,
       ROUND(o.items_sub_total + o.delivery_charges - o.discount
             + COALESCE(SUM(oi.extra_charges), 0), 2) AS expected_total_before_fee,
       o.total_before_fee, o.razorpay_fee, o.grand_total_fee_included
  FROM orders o
  LEFT JOIN order_items oi ON oi.order_id = o.id
 WHERE o.id = '<order-id>'
 GROUP BY o.id;

-- Old table must be gone
SHOW TABLES LIKE 'product_personalizations';
```

## 14. Cleanup

- [ ] Remove disposable products P1/P2 through the manager UI (or SQL on staging).
- [ ] Delete test orders/items/cart/wishlist rows you created, or roll back the staging snapshot.
- [ ] Restore any variant flags changed during OR-02/OR-03.
- [ ] Turn the `BACKEND_PLACE_ORDER` toggle back to its original state if you changed it.

## 15. Sign-off

Record for every case: test id, build/commit, environment, fixture ids, expected result, actual result, screenshot/network response, and pass/fail.

Blockers: missing required-personalization gate, invalid/unvalidated personalization stored, wrong fee base, extra charge multiplied by quantity, extra charge missing from `total_before_fee`, a rejected personalization that still carries an extra charge, status badges missing or wrong on shopper/manager/refund cards, invoice/refund totals that disagree with `grand_total_fee_included` / `total_before_fee`, or extra-charge/status actions reachable on non-pending orders. Cosmetic copy issues are not blockers.
