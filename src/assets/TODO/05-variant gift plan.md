# 05 — Variant Gift Plan (a variant includes another catalog variant as a gift)

- Status: Draft for owner answers. Nothing in this plan is implemented yet.
- Plan file: `src/assets/TODO/05-variant gift plan.md`.

## 0. Terms used in this plan

- **Host variant (B)**: the paid variant the shopper opens and buys. It may include a gift.
- **Gift variant (A)**: the other catalog variant that comes free with B.
- **Surprise mode**: the manager keeps the "Show the gift" toggle off. The shopper sees that a gift is included, but the page and API do not reveal what it is.
- **Reveal mode**: the manager turns "Show the gift" on. The shopper can click a gift button and see variant A, its product, and a link to its page.

Two nearby features keep their own names so they never get mixed up with this one:

| Feature | What it is | Plan 05 action |
| --- | --- | --- |
| `product_gift_included` ("Gift Included" text list on a base product) | Free-text lines shown in the product detail cards (for example "Gift wrap", "Handmade card"). | Keep it unchanged. A product can show both the text list and the variant gift row. |
| Plan 03 "gift order" (`orders.is_gift`) | Checkout option that marks an order as a gift and hides prices on the slip. | Keep it separate. No change to plan 03. |
| Plan 04 global option value images | Thumbnails for option values such as Red. | Independent. No shared table or UI. |

## 1. The experience in one example

1. A manager opens variant **B** on its edit variant page (`/manager/product-studio/products/{productId}/variants/{variantId}`).
2. In the new **Gift** card the manager turns on **This variant includes a gift**, searches the active catalog and picks variant **A** (any active variant of any active product, for example a mini keychain). Self is not offered.
3. **Show the gift on the storefront** stays off by default. B is now a surprise-gift variant.
4. On B's public product page the buy box shows: **Free gift included** with the line **A surprise gift comes with this piece.** No name, photo, price or link is sent to the browser. The public API payload contains only `gift: { revealed: false }`.
5. Later the manager turns **Show the gift on the storefront** on. The same buy box now shows **Free gift included** and a **See gift** button. Clicking it opens a small dialog showing A's photo, product name, variant name, option values and a **View gift product** link that opens A's public page in a new tab. Here the public payload contains the gift summary.
6. When a shopper checks out, the order records the included gift next to the paid line so the manager can pack it. The gift costs ₹0 and adds no delivery charge.

## 2. Questions to decide (please answer these)

Fill the **Your answer** column with the letter/number of your choice, or reply "use defaults" to accept every recommended answer. The rest of the plan is written on the recommended answers.

### A. Gift model

| # | Question | Options | Recommended | Your answer |
| --- | --- | --- | --- | --- |
| Q1 | How many gift variants can one host variant include? | a) One gift variant per host variant (first pass). b) Several gift variants per host variant. | **a)** One. The table can grow to many later without a rewrite. | |
| Q2 | Which variants can be picked as the gift? | a) Any variant that is active and belongs to an active product in the catalog. b) Only other variants of the same base product. | **a)** Any active catalog variant. B can gift a variant of another product or another variant of its own product. B can never gift itself. | |
| Q3 | Can the same variant A be the gift for more than one other variant (B and C)? | a) Yes. b) No, a variant can be gifted by only one host. | **a)** Yes. No extra limit. | |
| Q4 | What happens when gifts form a chain (B gifts A, and A itself gifts C)? | a) No chaining: buying B gives only A; A's own gift is not added. b) Chaining: buying B gives A and C. | **a)** No chaining. Each host has exactly one gift. | |
| Q5 | Does the gift also apply when the gift variant is sold normally at its own price? | a) Yes, A remains a normal sellable variant. b) No, A becomes gift-only and is hidden from catalog sale. | **a)** Yes, A stays a normal variant. | |
| Q6 | How many gift units come with each purchased unit of B? | a) One A per one B (buy 2 B → get 2 A). b) One A per cart line or per order regardless of B quantity. c) A manager-set quantity per unit. | **a)** One per unit. | |

### B. Surprise vs reveal on the storefront

| # | Question | Options | Recommended | Your answer |
| --- | --- | --- | --- | --- |
| Q7 | What is the default state of the "Show the gift" toggle when a manager picks a gift? | a) Off (surprise) until the manager turns it on. b) On (revealed) by default. | **a)** Off. The manager decides to reveal. | |
| Q8 | What does the shopper see in surprise mode? | a) A **Free gift included** badge plus **A surprise gift comes with this piece.** Nothing clickable, no name or photo. b) Only the badge **Free gift included**. c) A button that teases the gift without details. | **a)** Badge plus one short line. No button. | |
| Q9 | In reveal mode, how does the shopper see the gift? | a) A **See gift** button opens a dialog with the gift photo, product name, variant name, option values and a **View gift product** link that opens A's page in a new tab. b) The gift card is always open on the product page. c) The button scrolls to the gift variant on the same page. | **a)** Button and dialog, with a new-tab link. | |
| Q10 | Should the gift dialog show the gift variant's normal price? | a) No price; show a **Free gift** label. b) Show the normal price crossed out with **Free**. c) Show the normal price and **Free**. | **a)** No price, just **Free gift**. | |
| Q11 | Can the shopper buy the gift variant separately from the dialog? | a) No direct add-to-cart in the dialog; the **View gift product** link opens its page where it can be bought. b) Yes, add a button in the dialog. | **a)** Link only. | |
| Q12 | Should collection cards also show a gift badge? | a) No, product page buy box only in the first pass. b) Yes, a small gift icon on cards. | **a)** Product page only. | |
| Q13 | Where on the product page does the gift row sit? | a) In the buy box, under the title/price and above the purchase controls. b) In the detail cards section near the existing "Gift includes" list. | **a)** Buy box, so it changes with the selected variant. | |

### C. Manager side and lifecycle

| # | Question | Options | Recommended | Your answer |
| --- | --- | --- | --- | --- |
| Q14 | Where does the manager set the gift? | a) A new **Gift** card on the edit variant page with: "This variant includes a gift" toggle, variant picker (search any active variant), preview of the picked variant, and "Show the gift on the storefront" toggle. b) A separate gift page. | **a)** Edit variant page, saved with the variant's Save button. | |
| Q15 | Must the picked gift be active, and must its product be active? | a) Yes, picker shows only active variants of active products, and save re-checks. Later if A or its product becomes inactive, keep the link, warn in the manager, and hide the gift row on B's public page. b) Allow inactive gifts, storefront still shows them. | **a)** Active only at save; later deactivation hides the gift on the storefront and shows a warning for the manager. | |
| Q16 | What happens if the manager deletes a variant that is someone's gift? | a) The gift link is removed from the host variant automatically; delete preview warns "This variant is the gift for N variant(s)". b) Block deletion until the manager removes it from every host variant. | **a)** Auto-remove link with a delete-preview warning. Past orders keep their gift snapshot. | |
| Q17 | Should the manager product overview page show a gift hint on variant rows? | a) Yes, a small line like **Gift: A (surprise)** / **Gift: A (shown)**. b) No, only the edit variant page shows it. | **a)** Yes, small read-only hint on the variant row. | |
| Q18 | What should the gift picker search match? | a) Product name, product code, variant name, SKU. b) SKU only. | **a)** All four. | |

### D. Cart, order, stock and money

| # | Question | Options | Recommended | Your answer |
| --- | --- | --- | --- | --- |
| Q19 | Is the gift free? | a) Yes: price 0, no delivery charge, not added to the subtotal or total. b) Add a small gift fee. | **a)** Free. | |
| Q20 | Should the cart line show the gift? | a) Yes: **Free gift included** plus **A surprise gift** in surprise mode, or the gift's variant name in reveal mode. No dialog in the cart. b) No gift text in the cart. | **a)** Text on the cart line. | |
| Q21 | Should the placed order keep a record of the gift for packing and history? | a) Yes: a snapshot table `order_item_gifts` linked to the paid order item (product name, variant name, SKU, quantity, whether it was revealed). Manager sees the full gift always. b) No, only live data; if the gift changes later the order shows nothing. | **a)** Snapshot per paid order item. | |
| Q22 | How does the customer see the gift on their order detail and invoice? | a) Same as at purchase: surprise mode prints **Free gift included** only; reveal mode prints the gift's product and variant name with ₹0. Manager side always shows the real gift. b) Always print the real gift name on the customer invoice. | **a)** Follow the mode recorded on the order. | |
| Q23 | Should stock of the gift variant change automatically when B is ordered? | a) No automatic check or deduction in the first pass. The manager card shows the gift variant's current stock as a hint and warns when it is 0 or hidden. b) Deduct one gift unit per B unit when the order is placed and restore it on cancel; block the order when gift stock is too low. | **a)** No automatic stock change in the first pass. Today the order flow does not deduct stock either, so this stays consistent. b) is a later follow-up. | |
| Q24 | What if the gift variant or its product becomes inactive after B is in the cart but before checkout? | a) The order is still placed, but no gift is recorded for that order. b) Checkout is blocked with a message. | **a)** Place the order without the gift. No surprise is promised for a gift that is not available. | |
| Q25 | Do gift units count as revenue or sold units in reports? | a) No. Gifts are not priced order items; revenue, items sub-total and sold-unit figures stay based on paid lines only. b) Yes, count them as sold units at ₹0. | **a)** No revenue or sold-unit effect. | |

### E. Relation to existing features

| # | Question | Options | Recommended | Your answer |
| --- | --- | --- | --- | --- |
| Q26 | Should the existing base-product "Gift Included" text list stay as it is? | a) Yes, keep it; a product page can show the product text list and the variant gift row. b) Merge the text list into the new gift feature. | **a)** Keep it separate. | |

## 3. Decisions and recommended design

These follow from the recommended answers above. Each one can change after your answers.

| # | Topic | Decision |
| --- | --- | --- |
| D1 | Storage | New table `product_variant_gifts`: one row per host variant (`variant_id` is the primary key), `gift_variant_id`, `show_gift`, created/updated metadata. One gift per host now; the table shape allows several later. No new columns on `product_variants`. |
| D2 | Surprise privacy | The public product API must never send the gift identity in surprise mode. Surprise payload is exactly `gift: { revealed: false }`. Reveal mode sends `gift: { revealed: true, variant: { ... } }`. No gift name, SKU, image or link in the surprise JSON, HTML or SEO metadata. |
| D3 | Gift resolution | A gift is "live" only when the host has a gift row, the gift variant is `active`, and the gift's product is `active`. Inactive, deleted or missing gift means no gift row on the storefront. |
| D4 | Gift relation rules | Any active variant of any active product can be a gift. A variant cannot gift itself. A variant can be the gift of many hosts. No chains and no recursive gifts. The gift variant stays a normal sellable variant. |
| D5 | Quantity and price | One gift unit per purchased unit of the host. Free: price 0, no delivery charge, not in subtotal or total. |
| D6 | Manager save | Saved through the existing variant `PUT` with two optional fields: `giftVariantId` (`undefined` = leave as is, `null` = remove gift, id = set gift) and `showGift` (optional boolean). Picking a gift without the show toggle saves surprise mode. Turning show on without any gift is a validation error. |
| D7 | Manager read | Existing variant `GET` adds a `gift` object with the picked variant summary, `showGift`, and an issue flag (`INACTIVE`, `PRODUCT_INACTIVE`, `MISSING`) so the edit page can warn about a stale gift. |
| D8 | Gift picker | New manager-only search endpoint returning active variants of active products, matched by product name/code, variant name or SKU, excluding the host variant and inactive records. |
| D9 | Deletion | Deleting the gift variant (or its product) removes the gift link by foreign key cascade. Variant and product delete previews add a line: "This variant/product is the gift for N variant(s)". Past orders keep their `order_item_gifts` snapshot with `gift_variant_id` set to `NULL`. |
| D10 | Storefront UI | Buy box gift row for the selected variant: surprise shows **Free gift included** + **A surprise gift comes with this piece.**; reveal adds the **See gift** button that opens a dialog with photo, product name, variant name, option values and a **View gift product** link (new tab). Row updates when the shopper switches option chips. |
| D11 | Cart | Each cart line that has a live gift shows the gift line: **Free gift included** plus the surprise line or the gift variant name in reveal mode. Cart totals do not change. |
| D12 | Order snapshot | New table `order_item_gifts`, one row per paid order item that includes a live gift at order placement. Stores gift variant id (nullable), product name, variant name, SKU, quantity (same as the paid quantity per Q6), and `was_revealed`. No change to `order_items` rows, prices or totals. |
| D13 | Manager and customer order views | Manager order view shows the real gift next to the paid item. Customer order view and invoice follow `was_revealed`: surprise prints only "Free gift included"; reveal prints the gift name with ₹0. |
| D14 | Invalidation | After a gift change on B, invalidate B's public payload like other variant edits. When the gift variant's status/name/image changes or its product status changes, also invalidate the cached public payloads of every host variant that gifts it. |
| D15 | i18n | All new copy goes through next-intl keys in `en.json` and `hi.json`: `manager.variant` for the Gift card and picker, storefront product namespace for the buy box and dialog, cart namespace for the line. |
| D16 | Existing features | `product_gift_included` stays as the product-level text list. Plan 03 gift orders stay separate. No change to personalization, stock sync, options, coupons or notifications. |

## 4. Data model and migrations

Two new tables, one migration file each, plus `LATEST_SCHEMA.sql` updates. No `ALTER` on existing tables.

### 4.1 `product_variant_gifts`

| Column | Type | Notes |
| --- | --- | --- |
| `variant_id` | `CHAR(40)` PK | Host variant B (`product_variants.id`) |
| `gift_variant_id` | `CHAR(40)` NOT NULL | Gift variant A (`product_variants.id`) |
| `show_gift` | `BOOLEAN` NOT NULL DEFAULT FALSE | FALSE = surprise, TRUE = revealed |
| `created_by` | `CHAR(40)` NOT NULL | Manager id |
| `updated_by` | `CHAR(40)` NULL | Manager id |
| `created_at` | `DATETIME` NOT NULL | UTC |
| `updated_at` | `DATETIME` NULL | UTC |

Keys and checks:

- `PRIMARY KEY (variant_id)` keeps one gift per host.
- `KEY idx_pvg_gift (gift_variant_id)` for "which hosts gift this variant" cleanup and invalidation.
- `FOREIGN KEY (variant_id) REFERENCES product_variants(id) ON DELETE CASCADE`.
- `FOREIGN KEY (gift_variant_id) REFERENCES product_variants(id) ON DELETE CASCADE`.
- `CHECK (variant_id <> gift_variant_id)` in the table, plus the same rule in the route.

```sql
CREATE TABLE product_variant_gifts (
    variant_id CHAR(40) NOT NULL PRIMARY KEY,
    gift_variant_id CHAR(40) NOT NULL,
    show_gift BOOLEAN NOT NULL DEFAULT FALSE,
    created_by CHAR(40) NOT NULL,
    updated_by CHAR(40) DEFAULT NULL,
    created_at DATETIME NOT NULL,
    updated_at DATETIME DEFAULT NULL,
    KEY idx_pvg_gift (gift_variant_id),
    CONSTRAINT chk_pvg_not_self CHECK (variant_id <> gift_variant_id),
    FOREIGN KEY (variant_id) REFERENCES product_variants(id) ON DELETE CASCADE,
    FOREIGN KEY (gift_variant_id) REFERENCES product_variants(id) ON DELETE CASCADE
);
```

### 4.2 `order_item_gifts`

| Column | Type | Notes |
| --- | --- | --- |
| `id` | `CHAR(40)` PK | `generateULID("oitg")` |
| `order_item_id` | `CHAR(40)` NOT NULL | Paid order item |
| `gift_variant_id` | `CHAR(40)` NULL | Set `NULL` if the variant is later deleted |
| `gift_product_name` | `VARCHAR(255)` NOT NULL | Snapshot |
| `gift_variant_name` | `VARCHAR(150)` NULL | Snapshot |
| `gift_sku` | `VARCHAR(100)` NOT NULL | Snapshot |
| `gift_quantity` | `INT` NOT NULL DEFAULT 1 | Same as the paid line quantity |
| `was_revealed` | `BOOLEAN` NOT NULL DEFAULT FALSE | Mode at order time |
| `created_at` | `DATETIME` NOT NULL | UTC |

```sql
CREATE TABLE order_item_gifts (
    id CHAR(40) NOT NULL PRIMARY KEY,
    order_item_id CHAR(40) NOT NULL,
    gift_variant_id CHAR(40) DEFAULT NULL,
    gift_product_name VARCHAR(255) NOT NULL,
    gift_variant_name VARCHAR(150) DEFAULT NULL,
    gift_sku VARCHAR(100) NOT NULL,
    gift_quantity INT NOT NULL DEFAULT 1,
    was_revealed BOOLEAN NOT NULL DEFAULT FALSE,
    created_at DATETIME NOT NULL,
    UNIQUE KEY uq_order_item_gift (order_item_id),
    FOREIGN KEY (order_item_id) REFERENCES order_items(id) ON DELETE CASCADE,
    FOREIGN KEY (gift_variant_id) REFERENCES product_variants(id) ON DELETE SET NULL
);
```

Notes:

- `order_item_gifts` is append-only after the order is placed, like `order_items`. Order cancellation does not delete it.
- If one paid line could ever include several gifts (Q1 = b), remove the unique key and add `sort_order`. Not needed for this pass.
- Update `src/lib/Database/Dump/LATEST_SCHEMA.sql` with both tables in the same step.
- Check the migration naming rules in `README_MIGRATIONS.md` and the existing `product_variant_stock_syncs` migration (`20261206132245971_variant_stock_sync.sql`) as the pattern for the link table.

## 5. API contract

All manager routes use `requireManager()`. Public reads stay under the existing public product endpoint. All responses use `Cache-Control: no-store` where the current routes do.

### 5.1 Manager read: `GET /api/manager/product-studio/[id]/variants/[variantId]`

Add to `VariantDetailResponse` in `src/utils/zod/product/manager.productDetail.zod.ts`:

```ts
gift: {
  variantId: string | null;
  showGift: boolean;
  available: boolean;
  issue: "INACTIVE" | "PRODUCT_INACTIVE" | "MISSING" | null;
  variant: {
    id: string;
    name: string;
    sku: string;
    status: "active" | "inactive";
    price: number;
    stock: number;
    productId: string;
    productName: string;
    productCode: string;
    productStatus: "active" | "inactive";
    imageUrl: string | null;
    optionValues: VariantOptionChoice[];
  } | null;
};
```

- Build it with one extra query from `product_variant_gifts` for `variant_id = ?`, joined to the gift variant, its base product, the first variant photo (same media rule as product lists, falling back to the product photo), and its option values.
- When the gift variant is deleted but a stale row somehow exists, return `variant: null` and `issue: "MISSING"`. (The cascade prevents this; keep the guard.)
- JSDoc `@returns` in the route gets the new `gift` block.

### 5.2 Manager write: `PUT /api/manager/product-studio/[id]/variants/[variantId]`

Extend `variantUpdateSchema` with:

```ts
giftVariantId: z.string().trim().min(10).max(40).nullish(),
showGift: z.boolean().optional(),
```

Route rules, inside the existing update handler and its transaction:

1. `giftVariantId === undefined`: leave any existing gift row alone. If `showGift === true` and no gift row exists, fail with a field error on `showGift`: "Pick a gift variant first".
2. `giftVariantId === null`: delete the gift row for this variant, whatever `showGift` says. Removing the gift always returns the variant to no-gift.
3. `giftVariantId` is an id:
   - It must not equal the host variant id: field error `giftVariantId` = "A variant cannot be its own gift".
   - Load the gift variant and its base product. Missing → field error "Gift variant not found". Inactive gift variant → "Pick an active gift variant". Inactive base product → "The gift's product is not active".
   - Upsert the row (`INSERT ... ON DUPLICATE KEY UPDATE gift_variant_id = ?, show_gift = ?, updated_by = ?, updated_at = ?`), with `show_gift` = `showGift === true`. Omitted `showGift` on a new gift stays FALSE (surprise); omitted `showGift` on an existing gift keeps the current value.
4. Existing field-error response shape stays: `details.giftVariantId` and `details.showGift` appear in the form error list. Add the two keys to `VARIANT_FIELD_KEYS` in `VariantDetailClient.tsx` and matching `fieldGiftVariant` / `fieldShowGift` copy in `manager.variant`.
5. Audit: keep the existing variant update audit; add `giftVariantId` and `showGift` to its metadata when present.
6. Invalidation: run the route's existing cache invalidation for B. If this save changes the host variant's `status` to inactive or back, also invalidate the host variants that gift this variant (`SELECT variant_id FROM product_variant_gifts WHERE gift_variant_id = ?`).
7. The `PUT` success response can stay as it is; the edit page reloads or uses the next `GET`, which includes `gift`.

Edge: if the variant is the gift variant and someone changes its status, step 6 covers it. If a base product's status changes in `PUT /api/manager/product-studio/[id]`, also invalidate the host variants whose live gift belongs to that product.

### 5.3 Gift candidate search: `GET /api/manager/product-studio/variants/gift-candidates`

New file `src/app/api/manager/product-studio/variants/gift-candidates/route.ts`. This path does not collide with the `[id]/variants/...` route because `product-studio/[id]` only matches a single dynamic segment under `product-studio/`.

- Query params:
  - `q`: trimmed search text (optional; empty returns the newest active variants, capped).
  - `exclude`: optional host variant id to leave out.
  - `limit`: default 20, max 30.
- Filter: `product_variants.status = 'active'`, `products.status = 'active'`, `product_variants.id <> exclude`.
- Match: `p.name LIKE ? OR p.code LIKE ? OR v.name LIKE ? OR v.sku LIKE ?`.
- Returns `ok: true` and `variants: { id, name, sku, status, price, stock, productId, productName, productCode, imageUrl, optionValues }[]`.
- `imageUrl` uses the variant photo first, then the product photo; `optionValues` from the existing option-value joins.
- No mutation, no cache.

### 5.4 Public product payload

`src/types/Collection.types.ts`:

```ts
export type CollectionVariantGift =
  | { revealed: false }
  | {
      revealed: true;
      variant: {
        id: string;
        sku: string;
        productId: string;
        productName: string;
        productSlug: string;
        variantName: string | null;
        href: string;
        imageUrl: string | null;
        optionValues: { option: string; value: string }[];
      };
    };
```

- Add `gift: CollectionVariantGift | null` to the full variant object in `CollectionProductResponse` where `personalization` lives (the variant object the page selects). `CollectionVariantRef` (the variant switcher list) needs no gift field; the selected full variant carries it.
- `src/utils/Product/productDetail.util.ts`:
  1. Collect the ids of the sellable/loaded variants that have a `product_variant_gifts` row. Query the gift rows joined to `product_variants gv` and `products gp`, filtering `gv.status = 'active' AND gp.status = 'active'`.
  2. For a live gift with `show_gift = 0`, attach `{ revealed: false }`. Do not select or attach the gift's name, id, SKU, image or URL in this branch.
  3. For a live gift with `show_gift = 1`, load the summary: variant name, product name/slug, SKU, category path for `buildProductHref(gp.slug, category, subcategory, gv.sku)`, variant image URL (first `product_variant_image` ordered by sort/created/id; fall back to the product's first image), and option values (`{ option, value }`).
  4. For no live gift, attach `gift: null`.
- Surprise-mode response must stay leak-free. Add a code review check: the query for gift rows only selects full gift data when `show_gift = 1`.
- Update the route JSDoc in `src/app/api/public/collections/product/route.ts` with the new `gift` field.
- No caching layer change beyond D14.

### 5.5 Cart

- `src/types/Cart.types.ts`: cart item gains `gift: null | { revealed: false } | { revealed: true; variantName: string | null; productName: string }` (no link needed in the cart).
- `src/utils/Cart/cart.util.ts` (`loadCart`): join `product_variant_gifts` with the same live rules (gift variant active, gift product active) and attach the same shape. In surprise mode send no gift identity; the cart page only needs the boolean.
- No change to add-to-cart validation, line totals or stock checks.
- Cart page UI: under the item name, show **Free gift included** + surprise line, or the gift variant name in reveal mode. Keep it inside the existing line layout so mobile does not overflow.

### 5.6 Order placement and order views

- `src/app/api/user/orders/route.ts` `POST`:
  - For each cart line, read the live gift (`product_variant_gifts` joined to active gift variant and active product; skip when not live per Q24).
  - After inserting the `order_items` row, insert one `order_item_gifts` row with the snapshot fields (ULID `oitg`), `gift_quantity = quantity` (Q6 = a), `was_revealed = Boolean(show_gift)`.
  - No change to `items_sub_total`, delivery charges, razorpay fee, `order.total` or the paid `order_items` rows.
  - No gift identity in notifications for surprise orders unless the notification is manager-side (the notification plan is separate; keep the same rule there).
- Order read helpers and views:
  - `src/utils/Order/orders.util.ts` and `src/app/api/user/orders/route.ts` `GET`: attach a `gift` to each order item: `{ revealed, productName?, variantName?, sku?, quantity }`. For surprise rows return only `{ revealed: false, quantity }`.
  - Manager order reads (`src/app/api/manager/orders/route.ts`, `src/app/api/manager/orders/[orderId]/route.ts`) attach the full gift: `{ giftVariantId, productName, variantName, sku, quantity, wasRevealed }`.
  - Manager order UI (`src/app/(components)/Pages/Manager/ManagerOrdersClient.tsx` and its detail view): show a gift line under the paid item, for example **Free gift: {variantName} · {sku} × {quantity}** with a **Surprise at purchase** note when `wasRevealed` is false.
  - Customer order UI (`src/app/(components)/Pages/Dashboard/OrdersClient.tsx` and its detail view): surprise rows show **Free gift included**; revealed rows show the gift name and variant.
  - Invoice (`src/utils/Order/orderInvoice.util.ts`): add the same customer-facing gift line under the paid item; surprise invoices print no gift name. No new price line and no total change.
- Suggested migration ordering: create the link table first, then `order_item_gifts`, both before any route code deploys.

## 6. Manager UI

### 6.1 Edit variant page (`VariantDetailClient.tsx`)

- Add a **Gift** card, placed beside the existing personalization / options sections. Copy examples:
  - Title: **Gift with this variant**
  - Toggle: **This variant includes a gift**
  - Picker button: **Pick gift variant** / **Change gift**
  - Reveal toggle: **Show the gift on the storefront**
  - Reveal hint: **Off = surprise. Shoppers see that a gift is included, but not what it is. On = shoppers can open the gift and see which variant they will get.**
- When the card is off and no gift exists, only the first toggle and hint show.
- When the first toggle is on:
  - If no gift is picked yet: show the picker button.
  - If a gift is picked: show a small preview card (thumbnail, product name, variant name, SKU, price, stock, status, a **Change** button and a **Remove gift** button).
  - Show the reveal toggle under the preview.
  - If the loaded data has `gift.issue` (`INACTIVE`, `PRODUCT_INACTIVE`, `MISSING`), show an amber warning under the preview: **This gift is no longer available on the storefront. Pick an active variant or remove the gift.** Keep the current gift visible so the manager can change it.
- Form state: add `giftVariantId: string | null` and `showGift: boolean` to `FormState`; send both in the existing `PUT` body. Turning the first toggle off sets `giftVariantId: null` and `showGift: false`.
- Picker dialog (`GiftVariantPicker`):
  - Search input with a short debounce, calls `GET /api/manager/product-studio/variants/gift-candidates?q=...&exclude={variantId}`.
  - Result rows: thumbnail, product name, variant name, SKU, price, stock. Empty and error states. Clicking a row selects it and closes the dialog.
  - States loading / no results / request failed with a Retry.
  - Keyboard and Escape close, like the existing `StockSyncModal`.
  - Do not save until the manager presses the page Save button.
- Add `giftVariantId` and `showGift` to the client error-key map and to copy keys in `en.json` and `hi.json` under `manager.variant`.

### 6.2 Manager product overview and delete previews

- `ProductDetailClient.tsx`: on each variant row add a small read-only gift line when a gift exists, e.g. **Gift: {variantName} · {productName} (surprise)** or **(shown)**. This needs `gift` summary fields added to the product detail route variant list (variant list query adds a light join: gift variant name, product name, show flag, availability). Small additive change.
- Delete previews:
  - Variant delete preview (`GET /api/manager/product-studio/[id]/variants/[variantId]/delete-preview`): add `giftForVariants` count (host variants that use this variant as gift) and `giftOf` info if this variant itself includes a gift. Show a warning line when `giftForVariants > 0`: **This variant is the gift for {count} variant(s). They will stop offering a gift.**
  - Product delete preview similarly adds the count for all variants of the product that are gifts. If the delete-preview UI lists impacts generically, add the row there.
- No need to change `productStudio.deletion.util.ts` counting beyond these preview fields; the FKs handle the cascade.

## 7. Storefront UI (`CollectionProduct.tsx` and cart)

### 7.1 Product page buy box

- Read `variant.gift` for the selected full variant.
- When `gift` is null: render nothing new.
- When `gift.revealed === false`:
  - A compact row in the buy box: gift icon + **Free gift included** + muted line **A surprise gift comes with this piece.**
  - Not clickable. No link, no photo, no product name.
- When `gift.revealed === true`:
  - The same row with **Free gift included** + a **See gift** button.
  - The button opens a small modal (Escape, backdrop click, close button) showing:
    - Gift photo (first image, placeholder icon if none), **Free gift** label.
    - Product name, variant name, option values as plain chips.
    - **View gift product** link using `gift.variant.href` with `target="_blank"` and `rel="noopener noreferrer"`.
    - No price and no add-to-cart button (Q10, Q11), unless your answers say otherwise.
- The row updates when the shopper changes option chips because it reads the selected variant object.
- Layout: keep it on one line on desktop and allow wrapping on narrow phones; do not push the Add to Cart controls out of place.
- All copy lives in the storefront product namespace in `en.json` and `hi.json`: banner line, surprise line, button label, dialog title, free label, view link, close label.

### 7.2 Cart

- In the cart item component, add a small non-interactive line under the item title: **Free gift included** + surprise line, or the gift variant and product name in reveal mode. The cart API gives no link or id for surprise gifts.

## 8. Edge cases and rules

1. **No spoiler on the surprise path.** Surprise gift identity must not appear in the public JSON, HTML, SEO metadata, cart JSON, customer order view or invoice. It may appear only in manager screens and manager APIs.
2. **Self-gift** is rejected in the picker (excluded) and on save.
3. **Gift becomes inactive:** storefront hides the gift row on the host immediately (live check at load); manager edit page warns with the issue flag; cart drops the gift line; at order time the gift is not recorded (Q24).
4. **Host variant has personalization:** gift row sits above the purchase controls. The personalization warning/dialog flow does not change. Buying a personalized B still gets the gift.
5. **Host B is a gift for another host C:** allowed; no chaining. Buying B includes B's own gift A; buying C includes only B, not A. Each host has exactly one gift.
6. **Gift variant is also a synced-stock variant:** stock is not checked or changed in this pass (Q23 = a), so stock sync is unaffected. The manager card reads the effective stock only as a hint.
7. **Gift variant is sold out or hides stock:** the gift row still shows if the gift variant and product are active (Q23 = a). The manager preview shows the stock so they can notice. If you prefer to hide the gift when stock is 0, answer Q23 with that preference.
8. **Gift variant is deleted while orders exist:** `order_items` may reference the gift variant only if it was also sold; `order_item_gifts.gift_variant_id` becomes `NULL` by FK and the snapshot names stay. Delete preview warns first.
9. **Gift renamed or image changed:** host storefront shows the new name/image on the next load after cache invalidation. Existing orders keep the snapshot from order time.
10. **Order cancellation or refund:** `order_item_gifts` stays attached to the order item for history. No money math changes because the gift is ₹0.
11. **Existing products with `product_gift_included` text list:** unchanged. Storefront shows both the text list in the detail cards and the variant gift row in the buy box when present.
12. **Gift id in URL or API:** the public product request for B must not accept a parameter that reveals a surprise gift. The summary is built only when `show_gift = 1`.
13. **Multiple currencies/prices:** gift price is never computed. No rounding edge cases.

## 9. Steps

### Step 1 — Migrations and schema

- Add migration for `product_variant_gifts` and migration for `order_item_gifts` (or one migration if README_MIGRATIONS allows two CREATE TABLE statements; follow its rule — the existing migrations use one change per file, so prefer two files).
- Update `src/lib/Database/Dump/LATEST_SCHEMA.sql` with both tables.
- No ALTER on existing tables.
- Check: reread migration and schema diff. SQL execution is the owner's at server start.

### Step 2 — Types and manager read/write APIs

- Extend `manager.productDetail.zod.ts`: `variantUpdateSchema` fields, `VariantDetail.gift`, `VariantDetailResponse.gift`, variant list gift summary types.
- Extend variant `GET` route: query the gift row and return the `gift` block; add JSDoc.
- Extend variant `PUT` route: validate and upsert/delete the gift row inside the existing update flow, audit metadata, cache invalidation (including hosts when status changes).
- Add `src/app/api/manager/product-studio/variants/gift-candidates/route.ts`.
- Extend product `PUT` route and status changes to invalidate host variants that gift a variant of that product.
- Check: `npx tsc --noEmit`, `npx eslint <touched files>`.

### Step 3 — Manager UI

- `VariantDetailClient.tsx`: Gift card, form state, payload fields, issue warning, preview, `GiftVariantPicker` dialog, error key mapping.
- `ProductDetailClient.tsx` variant rows: read-only gift hint; product detail route adds the light gift summary to its variant list.
- Delete previews (variant and product routes plus their dialogs): gift-for count and warning.
- Add `en.json` and `hi.json` keys under `manager.variant`, `manager.product`, `manager.deletePreview` (or whichever namespace the dialogs use).
- Check: `npx tsc --noEmit`, `npx eslint <touched files>`, `npm run i18n:check`.

### Step 4 — Public product payload and product page

- `Collection.types.ts`: add `CollectionVariantGift` and the `gift` field on the full variant and response types.
- `productDetail.util.ts`: load live gifts for the variants; attach surprise `{ revealed: false }` or revealed summary with image, option values, href, product/variant names. Keep surprise free of identity.
- Update public product route JSDoc.
- `CollectionProduct.tsx`: buy box gift row (surprise and reveal) and the gift dialog.
- Add storefront i18n keys.
- Check: `npx tsc --noEmit`, `npx eslint <touched files>`, `npm run i18n:check`.

### Step 5 — Cart

- `Cart.types.ts`, `cart.util.ts`: attach live gift state to cart items, leak-free in surprise mode.
- Find the cart page's client component from `src/app/[locale]/cart/page.tsx` and add the gift line under the item.
- Add cart i18n keys.
- Check: `npx tsc --noEmit`, `npx eslint <touched files>`, `npm run i18n:check`.

### Step 6 — Order placement and order views

- `src/app/api/user/orders/route.ts` `POST`: snapshot live gifts into `order_item_gifts` after each paid line. No price change.
- Order read helpers (`orders.util.ts`, user orders `GET`, manager orders `GET`) attach gift data.
- Customer order views: surprise/reveal line. Manager order views: full gift line plus a "Surprise at purchase" note when needed.
- Invoice: customer-facing gift line per `was_revealed`.
- Add i18n keys for order and invoice copy.
- Check: `npx tsc --noEmit`, `npx eslint <touched files>`, `npm run i18n:check`.

### Step 7 — Cleanup and verification

- Confirm the surprise leak rule across public product JSON, cart JSON, customer order JSON and invoice.
- Confirm every error key in `VariantDetailClient` has copy.
- Confirm delete previews and the gift candidate route handle empty input.
- Run `npx tsc --noEmit`, `npx eslint <all touched files>`, `npm run i18n:check`.
- Report changed files and commands run. Do not start the app. Hand over the checklist in §10.

### Step 8 — Documentation (only when the owner asks)

- `src/assets/docs` stays read-only until this step is requested.
- Then update `README_PRODUCT_STUDIO.md` (gift link table, manager Gift card, variant API fields), `README_COLLECTIONS.md` (variant `gift` payload and buy box row), and the order docs for `order_item_gifts` and the invoice line.

## 10. Manual QA checklist for the owner

- Start the app so both new tables are created. Confirm `product_variant_gifts` and `order_item_gifts` exist with their keys.
- On variant B's edit page, turn on **This variant includes a gift**. The picker searches active variants only; B itself never appears; inactive variants and variants of inactive products never appear.
- Pick variant A and save with **Show the gift** off. Open B's public page: **Free gift included** + **A surprise gift comes with this piece.** No gift name, photo, SKU or link on the page.
- Open the public product API response for B in DevTools or curl: the surprise variant has `gift: { revealed: false }` and no gift identity anywhere in the JSON.
- Back in the manager, turn **Show the gift on the storefront** on and save. Reload B's public page: the **See gift** button appears. Click it: the dialog shows A's photo, product name, variant name and option values. **View gift product** opens A's page in a new tab.
- Switch B's option chips to another variant without a gift: the gift row disappears. Switch back: it returns.
- Save errors: turn show on with no gift (should be rejected or blocked in the UI); try forcing self as gift through DevTools (400 with field error); force an inactive gift id through DevTools (400).
- Make A inactive (or its product inactive). B's public page hides the gift row. B's edit page shows the amber warning. Cart drops the gift line for B. Placing an order for B succeeds without a gift record.
- Make A active again. The gift returns on the next page load.
- Add B to the cart: the cart line shows **Free gift included** + the surprise line (or gift name in reveal mode). The cart subtotal does not change.
- Place an order with 2 × B: order detail shows one gift line with quantity 2. Manager order view shows A's product name and variant name. Customer order view and invoice show only **Free gift included** for a surprise order, and the real gift name with ₹0 for a revealed order.
- Check totals on the order: items sub-total, delivery, fee and grand total match the paid lines only.
- Cancelled order keeps its gift snapshot in the manager view. No money math changes.
- Delete preview for variant A shows it is the gift for 1 variant. Delete A: the link on B is removed, B's edit page shows no gift, past orders still show the old gift snapshot. If A cannot be deleted because of existing orders, the existing block remains.
- Gift for a variant of another product works, including a variant from an inactive product being rejected.
- Chain check: B gifts A and A gifts C. B's page reveals (if enabled) only A; buying B records only A as the gift.
- Existing base product "Gift includes" text list still shows as before, alongside the new variant gift row when both exist.
- Switch the UI to Hindi and confirm all new gift copy in the manager, product page, dialog, cart, order and invoice renders and fits.

## 11. Risks and notes

- **Spoiler leak is the biggest risk.** Surprise mode must not send the gift identity to public clients. Keep the gift lookup split by `show_gift` so the surprise path never loads the gift's name, SKU, image or URL, and review every public payload that reads the variant: product detail, cart, orders, invoice, SEO metadata and any future notification.
- **Cache invalidation across hosts.** Changing gift variant A (status, name, photo, product status) changes host B's public page. D14 adds host invalidation on those writes; verify the writes that change a variant's status or image call it.
- **Deletion cascades.** Deleting A removes B's gift link silently at the database level; the delete preview warning is the manager's only notice. Add the preview counts so the warning is real.
- **Order history after deletion.** `order_item_gifts.gift_variant_id` uses `ON DELETE SET NULL`; snapshot columns keep the names and SKU. Do not rely on the FK id for history.
- **Two separate gift ideas.** Existing `product_gift_included` is a text list on the product page; plan 03 adds `orders.is_gift` for gift wrapping. This plan uses `product_variant_gifts` and `order_item_gifts`. Keep the naming and copy distinct ("Gift with this variant" / "Includes a gift" vs "Gift order" wrapping).
- **No stock automation.** Q23 = a means B can be sold even when A has no stock; the manager sees stock in the picker and card but nothing blocks the order. If that is not acceptable, choose Q23 = b, which adds stock deduction and restore on cancel and touches stock sync, order cancel and refund flows.
- **No price interaction.** Gift rows are never priced order items. Revenue reports, order recalculate, cancellation refunds and discount codes (plan 01) keep working on paid lines only.
- **Site-wide uniqueness assumptions.** A variant can be the gift for many hosts (Q3 = a); the delete preview must count hosts, not assume one.
- **Candidate search scale.** The catalog may grow; the search endpoint caps results and uses indexed columns. The picker must not load every variant into the browser.

## 12. File index

### New files

| File | Purpose |
| --- | --- |
| `src/lib/Database/Migrations/<ts>_product_variant_gifts.sql` | Link table between host variant B and gift variant A |
| `src/lib/Database/Migrations/<ts>_order_item_gifts.sql` | Order-time gift snapshot table |
| `src/app/api/manager/product-studio/variants/gift-candidates/route.ts` | Active catalog variant search for the gift picker |
| `src/app/(components)/Pages/Manager/GiftVariantPicker.tsx` | Search dialog used on the edit variant page |

### Modified files

| File | Change |
| --- | --- |
| `src/lib/Database/Dump/LATEST_SCHEMA.sql` | Both new tables |
| `src/utils/zod/product/manager.productDetail.zod.ts` | `variantUpdateSchema` gift fields, `VariantDetail.gift`, gift summary types, variant-list gift hint |
| `src/app/api/manager/product-studio/[id]/variants/[variantId]/route.ts` | GET returns `gift`; PUT validates and saves gift and show toggle; invalidation |
| `src/app/api/manager/product-studio/[id]/route.ts` | Product overview variant list gift hint; product status change invalidates host variants |
| `src/app/api/manager/product-studio/[id]/variants/[variantId]/delete-preview/route.ts` | Gift-for count and warning |
| `src/app/api/manager/product-studio/[id]/delete-preview/route.ts` | Gift-for count for the product's variants |
| `src/app/(components)/Pages/Manager/VariantDetailClient.tsx` | Gift card, preview, toggles, picker, form state, error map |
| `src/app/(components)/Pages/Manager/ProductDetailClient.tsx` | Read-only gift hint on variant rows |
| Delete-preview dialogs (manager) | Show the gift warning line |
| `src/types/Collection.types.ts` | `CollectionVariantGift`, `gift` on the full variant |
| `src/utils/Product/productDetail.util.ts` | Live gift lookup, surprise/revealed payload, href and image URL |
| `src/app/api/public/collections/product/route.ts` | JSDoc for `gift` |
| `src/app/(components)/Pages/CollectionProduct.tsx` | Buy box gift row and reveal dialog |
| `src/types/Cart.types.ts`, `src/utils/Cart/cart.util.ts` | Cart line gift state |
| Cart page client component (under `src/app/[locale]/cart/page.tsx`) | **Free gift included** line |
| `src/app/api/user/orders/route.ts` | Snapshot `order_item_gifts`; customer order reads |
| `src/utils/Order/orders.util.ts` | Gift data on order items |
| `src/app/api/manager/orders/route.ts`, `src/app/api/manager/orders/[orderId]/route.ts` | Full gift data for manager order views |
| `src/app/(components)/Pages/Manager/ManagerOrdersClient.tsx` | Manager gift line and surprise note |
| `src/app/(components)/Pages/Dashboard/OrdersClient.tsx` | Customer gift line |
| `src/utils/Order/orderInvoice.util.ts` | Customer-facing gift line |
| `src/i18n/messages/en.json`, `hi.json` | Manager, storefront, cart, order and invoice gift copy |
