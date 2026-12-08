# Product Studio — module notes

Scope: everything under `/manager/product-studio` and `/api/manager/product-studio`.
General rules are **not** repeated here — see `README_API_STRUCTURE.md`,
`README_TYPESAFETY.md` and `README_UI_UX.md`. This file records what Product
Studio does and the rules specific to it.

## What it does

The manager surface for the catalogue: one hub page, the two shared pools every
product draws from, and the base-product form that turns them into a product.

| Path                                                                       | What it does                                                                                   |
| -------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `/manager/product-studio`                                                  | Hub — catalogue snapshot, section cards, recently updated products                             |
| `/manager/product-studio/categories`                                       | Global Categories — main categories and their sub categories                                   |
| `/manager/product-studio/options`                                          | Global Options — option pools (Colour, Size, Material) and the values inside them              |
| `/manager/product-studio/tags`                                             | Global Tags — the reusable tag master (search, rename, delete unused)                          |
| `/manager/product-studio/products/new`                                     | Add a product — create the **base** product                                                    |
| `GET /api/manager/product-studio/overview`                                 | Counts for the hub: products, variants, categories (`total`, `root`), options, recent products |
| `GET/POST/PUT/DELETE /api/manager/product-studio/categories`               | Read the category tree with totals; create, rename/move and delete                             |
| `GET/POST/PUT/DELETE /api/manager/product-studio/options`                  | Read options with their values nested; create, rename and delete                               |
| `POST/PUT/DELETE /api/manager/product-studio/options/values`               | Add, rename and delete a value inside an option                                                |
| `GET/POST /api/manager/product-studio/tags`                                | List tags with usage counts (optional `?search=`), or create/reuse a tag                       |
| `PUT/DELETE /api/manager/product-studio/tags/[tagId]`                      | Rename a tag (slug regenerated) or delete an unused one                                        |
| `POST /api/manager/product-studio`                                         | Create a base product with its categories, options and values                                  |
| `GET/PUT/DELETE /api/manager/product-studio/[id]`                          | Read, edit or hard-delete a base product                                                       |
| `GET /api/manager/product-studio/[id]/delete-preview`                      | Impact preview for deleting a base product                                                     |
| `POST /api/manager/product-studio/[id]/option-impact`                      | Impact preview for the choices an edit-form save removes (additions retire nothing)            |
| `POST /api/manager/product-studio/[id]/variants`                           | Generate variants — created `inactive`; append-only, or full recreate when a row is outdated   |
| `GET /api/manager/product-studio/[id]/variants/[variantId]/delete-preview` | Impact preview for deleting one variant                                                        |
| `DELETE /api/manager/product-studio/[id]/variants/[variantId]`             | Hard-delete one variant when no linked order is in progress                                    |

- `api/manager/products` was merged into `api/manager/product-studio` — never
  recreate the old folder, and treat a reference to the old path as a bug.

## Files

- Page routes: `src/app/[locale]/manager/product-studio/{page.tsx,categories/page.tsx,options/page.tsx,products/page.tsx,products/new/page.tsx,products/[product_id]/page.tsx,products/[product_id]/edit/page.tsx,products/[product_id]/variants/[variant_id]/page.tsx}`
  — thin pages that render a client component. They sit inside `[locale]`, so
  the studio renders in English _and_ Hindi (`/hi/manager/product-studio`); see
  `README_INTERNALISATION.md` before adding copy.
- Page clients: `src/app/(components)/Pages/Manager/{ProductManagerClient,GlobalCategoriesClient,GlobalOptionsClient,AddProductClient,EditProductClient,ProductDetailClient,VariantDetailClient}.tsx`
- Destructive-action review: `src/app/(components)/Pages/Manager/DeletionImpactDialog.tsx`
- Schemas + response types: `src/utils/zod/product/manager.{category,option,product,productDetail,productDeletion}.zod.ts`
- Shared slug helper: `src/utils/Slug/slug.util.ts`
- Deletion/retirement engine: `src/utils/ProductStudio/productStudio.deletion.util.ts`; completeness helper: `productStudio.variant.util.ts`
- Order guards and snapshots: `src/utils/Order/orderStatus.util.ts`, `src/utils/Order/orderSnapshot.util.ts`

## Params handling for dynamic routes

- Dynamic route pages (`[product_id]/page.tsx`, `[product_id]/variants/[variant_id]/page.tsx`) use `useParams()` from `next/navigation` instead of awaiting the params Promise.
- These pages must have the `"use client"` directive at the top since `useParams` is a client hook.
- Example: `const { product_id } = useParams<{ product_id: string }>();`

## Data

- `categories(id, name, slug UNIQUE, parent_id)`, `product_categories(product_id, category_id)`
- `global_options(id, name UNIQUE, description)`, `global_option_values(id, option_id, value)` + `UNIQUE (option_id, value)`
- `product_options(product_id, global_option_id ON DELETE RESTRICT)`, `product_option_values(option_id, global_option_value_id ON DELETE RESTRICT)`
- `order_items.product_id` is the line's durable product link; `order_items.variant_id` is nullable and the existing RESTRICT FK is kept. Deleting a variant clears the id first instead of dropping a differently named FK.
- `order_item_categories` is an **immutable snapshot** of the categories that earned each order line. Category revenue joins this table, not `product_variants`/`product_categories`, so deleting or renaming a product/category cannot erase history. New checkout code must call `snapshotOrderItemCategories()` after inserting an order item.

Rules enforced in the APIs:

- Categories are **two levels only** — a sub category can never be a parent, and
  `PUT` refuses to move a category that has children under another parent.
- Slug is unique per table and generated from the name when left blank; the
  shared helper does the suffixing, the API does not.
- Deleting an option cascades its own values. A category, option or value is
  refused with a 409 and a readable reason only while something still uses it.
  A category that still has sub categories is **never deleted**: `parent_id` is
  `ON DELETE SET NULL`, so the children would be promoted to the top level and
  every category-path URL would change. The API refuses with a 409 and the UI
  disables the delete, asking the manager to move the sub categories to another
  category or delete them first. Dead links left behind by an earlier product
  edit (`status = 'inactive'`) are cleaned up first when no variant points at
  them, so they cannot block a delete.
- Per-product options reference the global pools by id — the option/value labels
  are copied into `product_options`/`product_option_values` at creation time, but
  the ids still point at the global pool.
- Audit entity types used here: `CATEGORY`, `OPTION`, `OPTION_VALUE`, `PRODUCT`.

## Pricing quiz ("Suggest price")

- Component: `src/app/(components)/Pages/Manager/PricingQuizModal.tsx`
  (`PricingQuizButton`). Maths: `src/utils/Pricing/pricing.util.ts` — components
  never re-derive it.
- Step 1 — monthly salary, hours per day, working days per month → hourly labour
  rate (`productiveHoursPerMonth` already applies `PRODUCTIVE_HOUR_SHARE = 0.85`).
  Working days are clamped to **31** (digits only via `clampDaysPerMonth`), so a
  month can never hold 45 days.
- **No hours, no rate.** `hourlyLabourRate` returns `null` — never ₹0 — when the
  salary or the productive hours are ≤ 0, because a ₹0 rate makes labour free and
  the quiz would suggest a price below cost. Step 1 then shows "—" and refuses
  to continue until the three answers define a rate; `quizCost` returns `NaN`
  (not 0) while the rate or the making time is missing, and step 3 says which
  input is missing instead of offering a price.
- Step 2 — material, making time, packaging, margin → cost per piece and price.
  Making time carries a small **min / hr** select next to the input; switching the
  unit rewrites the shown number (90 → 1.5) while the cost model always receives
  minutes.
- Margin keeps its sign (`-100` … `1000`, clamped by `QUIZ_MARGIN_PERCENT`),
  because a negative margin is how the admin sees the answers price a piece
  below cost. `quizPriceBreakdown` returns cost, price, the clamped margin and
  `isLoss`; `quizPrice` is only the number from it.
- A below-cost suggestion is shown, flagged on the step-2 summary and on every
  rounding mode that lands under the cost — but **never applied**: "Use" is
  disabled until the admin fixes the answers. No loss, no price.
- Step 3 — floor / ceil / original ending, or a typed final price.
- Step 1's three answers are remembered for the tab session in `sessionStorage`
  under `crafti:pricing-quiz:labour`: written on every edit, read in `openQuiz`
  when the dialog opens (never in a `useState` initialiser — that would mismatch
  the server HTML).
- Money inside the quiz uses `formatCurrency(value, { maximumFractionDigits: 2 })`
  because it deals in paise-accurate amounts.
- **The quiz is the only source of a price — nothing is guessed for it.**
  `suggestPrice()` returns `QUIZ_SUGGESTED_PRICE = 0` (it used to return a flat
  ₹100 that read like a calculation). The generate-variants form starts empty
  and refuses to create without a rate, the API answers 400 for a missing/0
  `startingPrice`, and the schema no longer defaults it to 100. A real price
  only comes from step 1's labour answers run through steps 2–3, or from the
  manager typing the rate they already know.

## Variant fields beyond price and stock

Every variant snapshots its own copy of the base product's presentational data.
Three of those fields are set on the variant page (`/manager/product-studio/products/[product_id]/variants/[variant_id]`):

| Field                   | Column                           | Behaviour                                                                                                                                                                                                                                                                                                                    |
| ----------------------- | -------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Show as out of stock    | `hide_stock`                     | Storefront reads the variant as **0 stock** (badge "Out of stock", cart refuses it, collection cards ignore it in `totalStock`). The real `stock` number is never changed, so unticking restores it instantly.                                                                                                               |
| Processing time         | `processing_time`                | Copied from `products.processing_time` when variants are generated; the variant page has a **Sync** button plus its own input. The product page shows the variant's value, falling back to the product's.                                                                                                                    |
| Minimum / maximum order | `min_order_qty`, `max_order_qty` | Optional, both 1–100 (`MAX_CART_QUANTITY`). Blank minimum = 1; blank maximum = no limit other than the shared 100-piece cart ceiling. Max must be ≥ min (zod `refine`). The product page and cart steppers start at the minimum and stop at the maximum; the cart API enforces the same bounds. Stock never caps a quantity. |
| Sync stock              | `product_variant_stock_syncs`    | The variant's count becomes the total of the variants picked in the dialog, recalculated on every read. Its own `stock` is kept as the fallback and the link rows are the only state. See [Synced stock](#synced-stock).                                                                                                     |

- `hideStock` defaults to `false` on every existing and newly generated variant.
- The product overview list shows a small **Hidden** chip on variants whose stock
  is hidden, so the manager can see the state without opening each one.

## Stock lives on the version

Stock is entered on each **version** (`product_variants.stock`), on its variant
page, next to the "show as out of stock" toggle. Options only describe the piece
— "Colour: Red", "Set: Set of 3" — and never keep or limit a count, so a product
cannot be sold out because of a value nobody can see.

The single rule lives in `src/utils/Cart/stockAvailability.util.ts`:
`availableUnits()` returns the count handed to it, or 0 when the variant is
inactive or `hide_stock` is set. The storefront, the collection cards and the
cart all call it, so they can never disagree. The count they hand in is the
**effective** count: the variant's own `stock`, or the total of the variants it
syncs from (see below).

- **`Only 1` should stay the first value of the Sets option.** The storefront
  opens a product on the plain pack — the variant whose values are all the first
  value of their option — so reordering throws the page onto the upgraded pack.
- The **Edit product** page only picks the options and their values; the
  **variant page** edits the stock number.
- **Nothing decrements stock yet** — there is no checkout route. A future
  checkout must decrement `product_variants.stock` inside the same `FOR UPDATE`
  transaction that reserves the variant, then recalculate every variant that
  syncs from it. `syncedVariantsAffectedBy()` in
  `src/utils/ProductStudio/productStudio.stock.util.ts` lists those dependants;
  the checklist lives in `src/assets/docs/Brainstorming/variant-stock-sync.md`.
- Earlier releases kept counts on option values (`tracks_stock`, `stock`,
  `hide_stock`). They are removed by
  `20261206100049032_drop_option_stock_tracking.sql`; the columns and their stored
  data are gone, and no editor ever wrote them after the studio moved stock to
  the version.

### Synced stock

A colour like **RANDOM** has no shelf of its own: it is cut out of the other
colourways, so its count is whatever RED + BLUE can still ship.

- The link lives in `product_variant_stock_syncs(variant_id, source_variant_id)`
  (`20261206132245971_variant_stock_sync.sql`). One row per source.
- The **Sync stock** button next to the stock box opens the product's other
  variants; ticking them and applying makes their total this variant's count.
  The dialog shows each source's contribution, and a source that is inactive or
  hidden contributes 0.
- The total is **derived on read, never stored**: `effectiveStockSql(alias)` is
  the SQL other queries use, `loadEffectiveStocks()` the JS equivalent. A source
  going out of stock therefore empties the synced variant at the same moment,
  with nothing to keep in step.
- The variant's own `product_variants.stock` is **kept** as the fallback. It is
  hidden while the list is non-empty, a variant save never overwrites it, and
  stopping the sync (or deleting every source, which cascades the rows) brings
  the variant back to it unchanged.
- The graph is **flat**: a source cannot itself be synced, and a variant that
  feeds another one cannot start syncing. This makes chains and cycles
  impossible by construction.
- `hide_stock` and `status` still apply on top — a synced variant the manager
  marked hidden reads as 0 publicly while the total keeps updating behind it.
- Product-level totals, low-stock alerts and the admin dashboard **skip synced
  variants** (`ownsStockSql(alias)`), so units are counted once, on the sources.
- The sync is **internal**: the manager's variant row shows a small
  **Stock synced** badge, while the storefront only ever sees the resulting
  count. The public API does not expose which variants are synced.

## Global tags

- One reusable master: `global_tags(id, name UNIQUE, slug UNIQUE)`. A tag is
  referenced, never copied — `product_tag_mappings` links base products and
  `product_variant_tag_mappings` links variant-specific tags. Both cascade on
  delete of the owner; the tag itself cascades out of the mappings.
- **Effective variant tags = base product tags + variant-specific tags.**
  Inherited tags are never inserted into the variant table and never
  synchronised. A variant editor shows the inherited chips read-only and excludes
  those ids from additional-tag suggestions.
- Saving a variant drops any submitted tag id already inherited from its base
  product. Updating base-product tags removes matching variant-only mappings, and
  `20261128120000000_remove_duplicate_variant_tags.sql` cleans existing duplicates.
- Limits: 15 tags per base product, 15 additional tags per variant, 100
  characters per tag. Enforced in zod (`tagIds` on the base-product create /
  update schemas and on the variant update schema) and again by the routes.
- Tag names are trimmed and whitespace-collapsed; the slug comes from the
  shared slug helper (`SLUG_SOURCES.global_tags`), so renaming can never leave
  a stale slug. A rename onto another tag's name answers 400 — tags are never
  silently merged.
- Creating a tag reuses an existing one with the same name (case-insensitive,
  DB collation) instead of failing on a duplicate.
- Deleting a tag is refused with 409 while any product or variant still uses
  it; the message carries both counts.
- After any product/variant tag edit, `pruneUnusedTags()` deletes global tags
  that no longer have a single mapping (`src/utils/Tags/tag.util.ts`).
- Admin UI: `TagInput` (`src/app/(components)/utils/TagInput.tsx`) — chips with
  a small ✕, autocomplete from the master, Enter/comma to add, inline create.
  It is used by Add a product, Edit product and the variant page.
- Audit entity type: `TAG` (added to the `audit_logs.entity_type` ENUM).

## Base products

- A base product is **not purchasable** and has no price or stock of its own —
  the variants built from it are what appear on the website. The form says this
  in a notice at the top; keep that notice.
- Creating one requires **at least one category** and **at least one option with
  at least one value** — that restriction lives in `baseProductCreateSchema` and
  is enforced again in the API.
- **Save is gated the same way on both forms** (`canSubmit` in the add and edit
  clients): a name of at least two characters, one selected category and one
  selected option that still carries a value. Keep the two blocks in sync — the
  zod schemas stay the source of truth for everything else.
- **The add form survives a closed tab.** Every field, the dimensions, the
  selected categories and tags and every selected option-value id are written to
  `localStorage` (`crafti:add-product:draft`, helpers in
  `src/utils/ProductStudio/productDraft.util.ts`) as the manager types, and
  restored on the next visit. Stored ids are matched against the pools that load:
  a deleted category or value is dropped (a restored sub category keeps its parent
  added again), never left silently selected. A successful create clears the
  draft, so the next Add a product starts blank. A blank form is never stored —
  the key is removed instead. **Reset form** (top right of the heading) wipes
  every field, every selection and the stored draft in one click.
- On **Add a product** the `code` and `slug` are generated server-side from the
  name (unique via the shared slug helper + a random code suffix); the manager
  never types them there. **Edit product** shows both at the top of "The basics":
  the **code is read-only** (greyed, `aria-readonly`) and the slug sits under it
  behind a fixed `/` prefix. The slug's **Sync with the name** pill runs the
  current name through the same `slugify` helper (`src/utils/Slug/slug.util.ts`)
  and the manager saves afterwards. The API refuses a slug another product
  already stores, answering 400 with the field error; it answers 400 for a
  `code` that differs from the stored one (an unchanged echo is accepted), so the
  field can never pretend a rename went through. Changing the slug is safe for
  links: storefront URLs are built from the code, and the public product page
  resolves by code, slug or id.
- **The prefix is born once and never moves.** `buildProductCode` draws four
  random distinct letters from the name *at creation* and stores them inside the
  code; `productCodePrefix(code)` (not the name) is what every variant SKU and
  later regeneration reads, so renaming a product keeps its SKUs — and the codes
  customers already quoted on WhatsApp — intact. See
  `src/utils/Formator/productIdentity.util.ts`:
  `product → PREFIX-P{YY}00-{last 4 of id}`, `variant → PREFIX-P{YY}{NN}-{last 4
  of id}-{VALUES}`. A hand-typed short code falls back to `PRD`.
- `is_featured` puts the product in the featured picks at the top of the
  **collections page** (`/collections`) — the home page shows no products at all;
  `main_showcase` makes it the thumbnail shown for its category.
- The write spans `products` + `product_categories` + `product_options` +
  `product_option_values` in a single transaction.
- When an option is ticked, its first value is pre-selected as the default; the
  manager can add or remove values per option. On **Edit product**, saved values
  and whole options can be unselected. **Adding is inert**: a save that only adds
  options/values writes nothing to `product_variants`, so the manager can keep
  saving while orders are in flight and repair the set later from the product
  page's Regenerate.
- **Removing is destructive.** Before writing, `POST /…/option-impact` returns
  the variants that link a removed choice: they are **deleted**, with their
  photos, links and cart/wishlist rows, and nothing is remapped or disabled. If
  any of them sits in an order that is not `delivered`/`cancelled` the save is
  refused with 409 `OPTION_CHANGE_BLOCKED_BY_ORDERS` plus the impact, and the
  shared dialog shows its amber blocked panel with Continue disabled.
- A save that deletes variants is a two-step action: the shared
  `DeletionImpactDialog` lists variants, photos, cart rows, wishlist saves,
  reviews/catalog links and the order history kept, then requires an explicit
  acknowledgement. The write carries `confirmVariantRemoval: true`; without it
  the API answers 409 `VARIANT_REMOVAL_CONFIRMATION_REQUIRED` plus the fresh
  impact, so a direct API caller cannot skip the review. The preview-vs-write
  race is deliberately accepted — the write re-plans and applies its own fresh
  impact.
- Removed values/options that no variant still links are deleted; ones still
  linked only become `inactive` when no variant references them — but a variant
  that linked them is gone by then, so in practice every removed choice that a
  variant used takes that variant with it. A removed whole option always does,
  because every variant links one of its values.
- A product delete is blocked while any of its order lines is not `delivered`
  or `cancelled` (checked by `order_items.product_id`, so a previously nulled
  `variant_id` cannot hide it). Finished order lines keep `product_id` and the
  category snapshot; only catalog rows are removed.
- Ticking a **sub category** also ticks its **parent main category**, on Add a
  product and on Edit product alike (`toggleCategory` in both clients). Unticking
  removes only that id, so the two levels always travel together.
- Validation is the shared `baseProductCreateSchema` (client parses before
  sending, the route parses again) — do not duplicate the rules in the UI.
- Form UX rule: every field that is not self-evident carries a `Hint` icon whose
  floating chip explains it, and the two meta fields have a
  “keep same as …” shortcut (`metaTitle` ← name, `metaDescription` ← brief).

## Hub (`ProductManagerClient`)

- Fed entirely by `GET /api/manager/product-studio/overview`.
- **Manage products**: Add a product (`/manager/product-studio/products/new`),
  All products, Variants & inventory.
- **Organise & curate**: Global Categories, Global Options.
- The Global Categories badge always shows the **parent** count
  (`counts.categories.root`), never the total.
- Do not re-add these removed cards: Options & values, Personalization fields,
  Features & care, Featured & showcase.

## Variants: generate → activate → delete

- Generation creates every variant **inactive**. The popup has two modes:
  - **Append-only** (every current variant still matches the options): only the
    ticked missing combinations are added; existing ones are skipped, so prices,
    stock and orders stay untouched. A combination whose variant was deleted
    reappears here. The signature set comes from the variants that currently
    exist.
  - **Recreate** (at least one variant no longer fills the active options — the
    product gained an option): the tick list is replaced by a read-only list of
    the full matrix, and the pink notice states that every current variant is
    deleted first. The call sends `mode: "all"`; without `confirmRecreate: true`
    the API answers 409 `VARIANT_RECREATE_CONFIRMATION_REQUIRED` plus the impact,
    which the client shows in `DeletionImpactDialog`. Confirming deletes every
    variant of the product (photos on ImageKit first, then rows/links) and
    creates the whole set again. A variant in an order that is not
    `delivered`/`cancelled` refuses it with 409 `VARIANT_RECREATE_BLOCKED` and
    the dialog opens blocked.
    **Starting price (₹)** and **Stock per variant** sit side by side from `sm`
    up and stack top-to-bottom on mobile (`grid-cols-1 sm:grid-cols-2`).
- Activating a variant (`inactive → active`) is refused by the API unless it has
  a name (≥ 3 characters), a short description (≥ 10), a description (≥ 20) and
  at least one photo — an original upload or a shallow link. The limits live in
  `VARIANT_ACTIVATION_RULES` (`manager.productDetail.zod.ts`); the variant page
  prints them in its status hint, so never hardcode a second copy.
- Name and description are **copied** from the base product (generation seeds
  them, the SyncButtons re-copy them), so both columns match `products`:
  `name VARCHAR(255)`, `description TEXT`, and `variantUpdateSchema` carries the
  same 255 / 20000 caps. Never re-tighten one side without a migration plus a
  schema change, or the sync button and variant generation start failing.
- A rejected save names the field and the rule, never the API's generic
  “Validation failed”: `invalidInput()` answers `{ error, details: { field:
[message] } }` and the variant page renders `details` (`describeDetails` +
  `VARIANT_FIELD_KEYS` in `VariantDetailClient`). Every field in
  `variantUpdateSchema` needs an entry there, or the raw key is printed.
- Disabling a variant asks for confirmation first (`ConfirmDialog`) because it
  deletes the variant's photos to free space: its original ImageKit uploads,
  every shallow link it holds, and other variants' links to those uploads. The
  variant row itself stays, inactive.
- A variant that appears in any `order_items` row can never be disabled through
  the variant form — the API answers 409 with a manager-readable sentence. The
  option-change and recreate flows never disable: a stale variant with an
  in-progress order **blocks** the action instead, so nothing is silently
  dropped from a live order.
- The variant page now has **Delete** next to Disable. Delete loads
  `/…/delete-preview`, shows the same two-step dialog and is refused with 409
  `VARIANT_HAS_ACTIVE_ORDERS` while a linked order is not delivered/cancelled;
  finished order lines survive with `variant_id = NULL` and their `product_id`
  keeps the product's order stats correct. Reviews stay on the product with
  `variant_id = NULL`; the product page still counts and lists them. Disable
  remains the non-destructive route and still removes photos.
- **Outdated combinations** are variants that no longer fill exactly one active
  value per active option (`isCompleteVariant` in
  `productStudio.deletion.util.ts`). They cannot be sold: the public product
  route filters them out before building chips or choosing a default version,
  the product page lists them in their own group with an **Outdated** badge, and
  `GET /api/public/collections` applies the same rule through its SQL twin
  `COMPLETE_VARIANT` — a product with only outdated variants is not listed at
  all, and an outdated variant can never supply a card price, stock, photo,
  category thumbnail, category count or the price-range filter. They return to
  normal only if the missing option/value is restored; otherwise delete them or
  Regenerate. **Keep the JS helper and the SQL fragment in step.**
- Disabling a **base product** asks the same confirmation, then deletes every
  variant's photos, marks every variant inactive and hides the product from the
  storefront. It is refused with 409 while any of its variants sits in an order.
- Product lists are split into **active products** and **disabled products**
  (each with its own pagination); the product page splits variants into
  **outdated**, **active** and **disabled** groups the same way.

## Version

- **1.100.127** — Six findings from the security sweep close at once. Demoted
  staff lose their powers on the next request (`users.role_version`, bumped on
  every role and status change, is compared with the token's copy), the site
  sends a CSP plus HSTS, nosniff, referrer and frame-ancestor rules, profile and
  password changes commit together, a slug race retries through
  `insertWithUniqueSlug` instead of surfacing as a 500, and every cart and
  wishlist mutation answers `no-store`. `/sitemap.xml` reads the catalogue once
  a day and lets the edge hold the XML, and a deleted ImageKit file leaves
  exactly one audit row: started, then the outcome.
- **1.100.126** — Sessions slide, then stop. `user_sessions` carries
  `last_seen_at`, so a device in use keeps its row while an idle one is pruned;
  the guard enforces the same idle (180 days) and absolute (365 days) windows
  the sign-in prune removes, and answers expired tokens with their own sentence
  instead of "no longer active". Both windows live in
  `Auth.sessionPolicy.util.ts` and are compared in SQL, so the table and the
  guard cannot drift apart.
- **1.100.125** — The admin user manager works on a phone. Rows become one card
  per account (tidier chips, a two-column action grid), the filter bar is a
  two-column grid, the pager is desktop-only, and refresh is a labelled button
  at every width instead of a lone icon hiding its own label below `sm`.
- **1.100.124** — Moving a saved piece to the cart stops being one-shot.
  `moved_to_cart_at` is rewritten on every move (it means *last moved*), the wishlist
  payload carries the quantity already in the cart, and the card swaps the move button
  for an "In your cart" link instead of offering a no-op. A request for a version that
  is already there changes nothing and answers `alreadyInCart`.
- **1.100.123** — A failed audit write is a visible gap, not silence. Routes keep
  swallowing `auditLog.log` failures so the admin's action still succeeds, but the
  service now counts each lost row (`AuditGap`), and `/admin/audit-logs` shows an
  "N actions succeeded without an audit row" banner — last failure time, plus the
  recent events — above the entries; the super-admin dashboard carries the same
  snapshot as `analytics.auditGap`. Pinned by `npm run test:audit`.
- **1.100.122** — A Redis outage is a degraded mode, not an off switch. One Lua
  script keeps every counter TTL in milliseconds (`PX`/`PEXPIRE`/`PTTL`, via
  `RateLimiter.windowTtlMs()`), and a rule with no Redis counts in a capped
  per-process bucket; `/api/auth/callback/credentials`,
  `/api/auth/profile/update` and `/api/public/reviews/submit` are `closed` on
  purpose. Pinned by `npm run test:ratelimit`.
- **1.100.121** — No hours, no rate, no price: `hourlyLabourRate` returns `null`
  instead of 0 when the salary or productive hours are empty, so a missing answer
  can no longer make labour free and the suggestion can no longer be silently too
  low. `quizCost` follows with `NaN`, and the quiz names the missing input
  instead of pricing.
- **1.100.120** — Pricing is never guessed. `suggestPrice()` returns ₹0 instead
  of a flat ₹100, the schema stops defaulting a new variant to 100, the
  generate form starts empty and refuses a price-less submit, and the API
  answers 400 rather than creating a variant at a placeholder rate. The quiz
  (labour answers → hourly rate → piece cost → margin) is the only real source.
- **1.100.120** — A product's code prefix is drawn once, at creation, and stored
  inside the code; every variant SKU reads it back from there, so renaming the
  product or regenerating its variants can no longer move a SKU a customer is
  already quoting. The code itself is read-only: the API answers 400 for a
  different one and **Edit product** shows it greyed out.
- **1.100.119** — The pricing quiz can no longer hand back a loss-making
  price: the margin keeps its sign and is clamped to `-100` … `1000`
  (`QUIZ_MARGIN_PERCENT`), `quizPriceBreakdown` reports the cost, the price,
  the clamped margin and `isLoss`, a below-cost suggestion is flagged on the
  summary and on every rounding mode that lands under cost, and **Use** stays
  disabled until the inputs are fixed. The making-time unit select now
  matches the height of the field beside it.
- **1.100.118** — Four dashboards, one per role. The profile menu gains a
  **Dashboard** entry for the customer account hub at `/dashboard`; **Admin
  Dashboard** moves to `/admin/dashboard` under the Admin section (it was
  listed under Super Admin), and `/admin` becomes the **Super Admin
  Dashboard**. Both admin routes share one client and one endpoint —
  `GET /api/admin/dashboard` reads the caller's role and returns the analytics
  block only for `super_admin` — so nothing is duplicated; the eyebrow now
  follows the scope instead of always reading “SUPER ADMIN”.
- **1.100.118** — Synced orphan disabling: disabling a variant that feeds
  others no longer deletes the links. A dependant is switched off only when
  every source it syncs to is inactive, so a variant still fed by a live
  sibling keeps selling; product disable inherits the same rule because it
  retires every variant. Links survive a disable, so re-enabling a source
  restores the graph instead of silently leaving the dependant on its own
  stock. An inactive variant can no longer be picked as a stock source; it
  must be reactivated first.
- **1.100.118** — Catalogue deletes are atomic: ImageKit files are removed
  first and the transaction commits only if that succeeded, with the file IDs
  logged as `orphanedFileIds` when a rollback leaves them behind. Google
  sign-in races return `signin_race_retry` / `google_identity_conflict`
  instead of a generic failure, and the landing-page order count documents
  that `baseHappyCustomers` is a base offset, not a real order count.
- **1.100.114** — Variant stock sync: a variant can draw its stock from sibling
  variants instead of holding its own — the stock box gains a **Sync stock**
  dialog, the shown count is derived on read (the saved stock stays as the
  fallback, only a flat graph is allowed, inactive/hidden sources contribute
  zero), product totals and low-stock alerts count each unit once, and the
  manager's variant row shows a **Stock synced** badge. The flag stays internal:
  the storefront only receives the resulting count, never which variants sync.
- **1.100.111** — Product Studio option changes are explicit: adding an option
  or value no longer touches `product_variants`, removing one hard-deletes its
  variants (refused while a linked order is in progress instead of downgraded to
  “disable”), Regenerate replaces the whole set behind a confirmation when a
  variant predates the options, and `/collections` now hides products whose
  every variant is still outdated.

## Before you finish

- `npx tsc --noEmit`, `npx eslint <the files you touched>` and `npm run i18n:check`.
- Run the manual deletion/option checklists in `README_MANUAL_QA_PRODUCT_DELETION.md` against staging after the migration is applied.
- After adding, moving or deleting a `route.ts`, run `npx next typegen` —
  otherwise `.next/types/validator.ts` keeps importing the old path and tsc fails.
- `src/proxy.ts` redirects signed-out `/manager/*` to `/login?callbackUrl=…` and
  answers 401 for `/api/manager/*`, so a 401 proves the guard, not that a page
  renders — say which one you actually checked.
