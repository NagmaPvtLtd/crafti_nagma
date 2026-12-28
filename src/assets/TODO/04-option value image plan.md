# 04 — Images for Global Option Values Implementation Plan

- Status: Draft for owner review. Nothing in this plan is implemented yet.
- Scope: one image per value inside a global option (for example Color → Red, Blue, Yellow), upload and remove from the Options & values screen, thumbnail display for that value, and cleanup when a value or its option is deleted.
- Codebase: Crafti Nagma — Next.js 16.5.1 (App Router), TypeScript, Tailwind CSS 4, MySQL locally / TiDB Cloud in production, Upstash Redis, ImageKit, NextAuth v4, Zod v4, react-hot-toast, next-intl.
- Plan file: `src/assets/TODO/04-option value image plan.md`.

## 0. Execution protocol

1. The owner reads this plan and answers the open questions in §10 (or says "use defaults").
2. Work runs step by step, 1 → 9.
3. After each step I report what changed and what checks ran, then wait for confirmation before the next step.
4. Every step follows the project rules:
   - Read the relevant Next.js guide in `node_modules/next/dist/docs/` before writing route or component code.
   - No code comments anywhere.
   - Relative imports only, no `@/` alias.
   - Always `query()`, never `execute()`.
   - IDs from `generateULID("img")` for new `imagekit_files` rows.
   - UTC timestamps from `getCurrentDateTime()`.
   - Shared Zod schema per API input under `src/utils/zod/<area>/`.
   - Migrations: one change per statement, no `AFTER` on a new column, no transactions, append-only files, update `LATEST_SCHEMA.sql` in the same change. Check constraints are dropped with the guarded pattern from existing migrations (see Step 1).
   - `src/assets/docs` is read-only until the owner asks for the documentation update (Step 9).
   - Static checks: `npx tsc --noEmit`, `npx eslint <touched files>`, `npm run i18n:check` when messages change.
   - Runtime testing (migrations, uploads, deletes, storefront rendering) is done by the owner. I do not start the dev server.

## 1. What exists now (facts the plan depends on)

### 1.1 Names: two different features

- `global_values` (the site-settings table, page `/manager/global-values`, `GlobalValues.service.ts`, `GlobalValuesClient.tsx`) stores named site figures such as the promo bar text. This plan does **not** touch it.
- `global_options` and `global_option_values` are the Product Studio option pools. An option is "Color", "Size" or "Material"; its values are "Red", "Blue", "Yellow". This plan adds images to `global_option_values` only.

### 1.2 Option tables and screens

- `global_options (id, name, description, created_by, updated_by, created_at, updated_at)`.
- `global_option_values (id, option_id, value, created_by, updated_by, created_at, updated_at)` with `UNIQUE (option_id, value)` and `FOREIGN KEY (option_id) REFERENCES global_options(id) ON DELETE CASCADE`.
- Product copies keep `product_option_values.global_option_value_id`, so every copied product value still points back to its global value id.
- Manager screen `/manager/product-studio/options` renders `src/app/(components)/Pages/Manager/GlobalOptionsClient.tsx`. Each option card shows its values as small pill chips: the value text opens a rename modal, and an X opens the delete confirmation.
- APIs:
  - `GET /api/manager/product-studio/options` returns every option with nested `values: { id, value, productCount }[]`, plus strip counts. This same endpoint feeds the Add Product and Edit Product option pickers (`OPTIONS_URL` in `AddProductClient.tsx` and `EditProductClient.tsx`).
  - `POST /api/manager/product-studio/options/values` adds values.
  - `PUT /api/manager/product-studio/options/values` renames a value.
  - `DELETE /api/manager/product-studio/options/values?id=` deletes one value when no `product_option_values` row still uses it. It first clears dead `inactive` links that no variant points at, then counts real usage and answers 409 while any link remains.
  - `DELETE /api/manager/product-studio/options?id=` deletes an option when no product uses it; its values are removed by the FK cascade.
  - `GET /api/manager/product-studio/options` response type `GlobalOptionValue` lives in `src/utils/zod/product/manager.option.zod.ts`.
- All option mutations call `invalidateCollectionsCatalogueCache()` after the write.

### 1.3 Where option values are displayed

- Options & values screen: `GlobalOptionsClient.tsx` option cards.
- Add Product and Edit Product option pickers: value chips under each selected option (`AddProductClient.tsx` around line 744, `EditProductClient.tsx` around line 880).
- Storefront product page: `CollectionProduct.tsx` option chips (around line 1654) built from `CollectionOption.values` (`src/types/Collection.types.ts`, `{ id, value }[]`). The data is loaded in `src/utils/Product/productDetail.util.ts` (`optionValueRows`, then `valuesByOption`; `options` is attached to the product payload). These rows are `product_option_values` copies; their `global_option_value_id` points at the global value.
- Manager product overview and variant page show compact chips built from `VariantOptionChoice { option, value }` in `ProductDetailClient.tsx` (around line 887) and `VariantDetailClient.tsx` (around line 456). `StockSyncModal.tsx` joins the values into plain text.
- The public product route `src/app/api/public/collections/product/route.ts` calls `loadProductDetail()` for each request and returns the `options` array with the product.

### 1.4 Image storage

- All media rows live in `imagekit_files`: `id`, `entity_type`, `entity_id`, `source_image_id`, `file_id`, `url`, `file_purpose`, `file_name`, `alt_text`, `sort_order`, `created_by`, `created_at`, `updated_at`.
- `entity_type` is `VARCHAR(50)` with CHECK constraint `chk_imagekit_files_entity_type` allowing `product_variant`, `product`, `product_review`, `order`.
- `file_purpose` is an ENUM: `product_variant_image`, `category_thumbnail`, `discount_picture`, `customer_review_photo`, `order_invoice_pdf`.
- `chk_imagekit_files_file_purpose_variant` ties each purpose to its entity type and requires `entity_id <> ''`.
- `chk_imagekit_files_origin` requires either a real upload (`source_image_id IS NULL AND file_id IS NOT NULL`) or a linked copy.
- Index `idx_imagekit_files_entity_id_sort_order_created_at (entity_id, sort_order, created_at)` exists in `src/lib/Database/Index/Indexing.ts`, so lookups by `entity_id` are already indexed. `uq_imagekit_files_link (source_image_id, entity_id)` does not block several rows with `source_image_id = NULL`.
- Existing migration `20261217150818377_imagekit_files_order_invoice_pdf.sql` shows the safe pattern for this table: guarded drop of the two CHECK constraints with prepared statements, widen the `file_purpose` ENUM, then add both CHECK constraints again with the new case included.
- `ImageKitService.upload(buffer, { folder, fileName, isPrivateFile })` validates with `uploadServerOptionsSchema`, rejects empty files (400) and files over 15 MB (413), converts raster images to WebP/AVIF, and stores public files when `isPrivateFile: false`.
- `ImageKitService.deleteFileStrict(fileId, context)` returns false when ImageKit refuses. `ImageKitService.deleteFile(fileId, context)` logs and swallows failures (it still writes a failure audit row).
- `uploadImageParamsSchema` in `src/utils/zod/imagekit.schemas.zod.ts` validates a supplied `File` and the 15 MB cap. Product media uploads use it.
- The review delete route removes ImageKit files first with `deleteFileStrict` and answers 502 when a file cannot be deleted, then deletes the database rows. This plan follows the same order.

## 2. Decisions that resolve the ambiguity

These are the recommended answers. Say "use defaults" to accept all of them.

| # | Topic | Recommended decision | Why |
| --- | --- | --- | --- |
| D1 | Which rows get images | Only `global_option_values` rows (Red, Blue, Yellow inside Color). `global_options` (the parent Color/Size) and the site `global_values` table do not get images. | Matches the request and keeps the change small. |
| D2 | Where the image is stored | One row in `imagekit_files` with `entity_type = 'global_option_value'`, `entity_id = global_option_values.id`, `file_purpose = 'option_value_image'`, `source_image_id = NULL`, `sort_order = 0`. No new column on `global_option_values`. | Reuses the central media table, upload guard, ImageKit storage and audit trail. Cleanup is explicit when a value is deleted. |
| D3 | Number of images per value | One image per value. Uploading again replaces the old image. "Remove image" clears it. A value without an image shows a neutral placeholder icon. | A swatch or thumbnail is a single picture. The request says "an image" per global value. |
| D4 | Migration shape | New migration widens `imagekit_files`: drop both CHECK constraints with the guarded prepared-statement pattern, extend `file_purpose` ENUM with `'option_value_image'`, re-add `chk_imagekit_files_entity_type` with `'global_option_value'`, re-add `chk_imagekit_files_file_purpose_variant` with the new branch `(file_purpose = 'option_value_image' AND entity_type = 'global_option_value' AND entity_id <> '')`. Update `LATEST_SCHEMA.sql` in the same step. No new index. | This table is shared by all media, so the purpose and entity checks must stay strict. The existing `entity_id` index serves the lookups. |
| D5 | Upload endpoint | New route `src/app/api/manager/product-studio/options/values/[valueId]/image/route.ts`, behind `requireManager()`. `POST` is `multipart/form-data` with one `file` field. | Keeps image actions with the value they belong to instead of overloading the variant media route. |
| D6 | Upload rules | Reuse `uploadImageParamsSchema` (one file, max 15 MB). Folder `ImageKitService.envFolder("options", optionId, "values", valueId)`, `fileNamePrefix: "option-value"`, `isPrivateFile: false`. Same file rules and conversion as product photos. | One upload guard for all images. Public files because the storefront shows the thumbnail. |
| D7 | Replace and remove order | Upload: upload the new file to ImageKit, then in one transaction lock the value row, delete its old `imagekit_files` rows and insert the new row, commit, then delete the old ImageKit file with `deleteFile` (logged, not fatal). If the database write fails after upload, delete the new file with `deleteFile` as cleanup. Remove: check the value exists, find its image rows, delete the ImageKit files with `deleteFileStrict`; if any fails answer 502 `IMAGE_DELETE_FAILED` and keep the row, else delete the `imagekit_files` rows. | A replace never leaves a value without an image when the new upload succeeds, and a failed remove never leaves an orphan file that the database forgot. |
| D8 | Delete cleanup | Value delete and option delete keep their current 404/409 checks. Only after the usage checks pass, collect the image rows of the affected value(s), delete the ImageKit files with `deleteFileStrict` (502 `IMAGE_DELETE_FAILED` on refusal, nothing deleted), then remove the `imagekit_files` rows and the value/option row in the same transaction. | A blocked delete must never strip the image from a value that stays. No orphan files or rows are left behind. |
| D9 | Thumbnail lookup | Add `imageUrl: string | null` to the options API value shape. Read it with the standard media order: `entity_type = 'global_option_value'`, `file_purpose = 'option_value_image'`, `entity_id = v.id`, `ORDER BY sort_order ASC, created_at ASC, id ASC LIMIT 1`. No fallback to product or variant photos. | One rule everywhere; the value id is the stable link even after renaming. |
| D10 | Where thumbnails show | Show a small round thumbnail next to the value name on: (1) the Options & values manager screen, (2) Add Product and Edit Product value chips, (3) storefront product page option chips. Manager product overview and variant page chips are a separate optional follow-up (open question Q3). | These three surfaces are where the value is chosen or managed. One shared thumbnail component keeps them identical. |
| D11 | Thumbnail UI | One shared client component `OptionValueThumb` renders a fixed-size round image with `next/image` `fill` + `object-cover` inside a `relative` box, and a placeholder icon (`ImageIcon` or `Palette`) when `imageUrl` is null. `alt` is the value name. The manager screen uses about 20 px; manager pickers about 16 px; storefront chips about 16 px. | Keeps markup and placeholder behaviour in one place. A `fill` image needs a sized relative parent. |
| D12 | Manager screen interaction | Each value chip gains a clickable thumbnail button on the left. Clicking it opens a small `ValueImageModal` for that value: larger preview or placeholder, **Upload image** / **Replace image**, **Remove image** when present, Cancel and Close. The value name still opens the rename modal; the X still opens the delete confirmation. On success the page reloads the options and closes the modal. | One-by-one upload per value with minimal change to the existing chip layout. |
| D13 | Cache and audit | Image upload, removal and delete cleanup call `invalidateCollectionsCatalogueCache()` after the write, like the other option writes. Upload writes `FILE_UPLOADED` / `IMAGEKIT_FILE`, removal writes `FILE_DELETED` / `IMAGEKIT_FILE` (with `valueId`, `optionId`, `fileId` in metadata). Value and option delete keep their existing audit rows. | Same pattern as product media. No new cache layers. |
| D14 | Existing products | No backfill and no change to product save routes. Existing `product_option_values` rows already carry `global_option_value_id`, so a product shows the new thumbnail as soon as its global value gets an image. Values without an image render exactly as today. | The image belongs to the reusable global value, not to each product copy. |
| D15 | Related features | No notifications, no change to the site `global_values` table, no change to `global_options` rows, no change to option/value rename or add behaviour. | Out of scope for this request. |

## 3. Data changes

### 3.1 `imagekit_files` migration

One new migration file named `<timestamp>_imagekit_files_option_value_image.sql`. It follows the order used by the invoice migration:

1. Guarded drop of `chk_imagekit_files_file_purpose_variant` from `information_schema.TABLE_CONSTRAINTS` with `PREPARE`/`EXECUTE` (copy the exact block from `20261217150818377_imagekit_files_order_invoice_pdf.sql`).
2. Guarded drop of `chk_imagekit_files_entity_type` in the same way.
3. Widen the enum:

```sql
ALTER TABLE imagekit_files
MODIFY COLUMN file_purpose ENUM(
    'product_variant_image',
    'category_thumbnail',
    'discount_picture',
    'customer_review_photo',
    'order_invoice_pdf',
    'option_value_image'
) DEFAULT NULL;
```

4. Re-add the entity check:

```sql
ALTER TABLE imagekit_files
ADD CONSTRAINT chk_imagekit_files_entity_type CHECK (
    entity_type = 'product_variant'
    OR entity_type = 'product'
    OR entity_type = 'product_review'
    OR entity_type = 'order'
    OR entity_type = 'global_option_value'
);
```

5. Re-add the purpose check with the existing cases plus the new one:

```sql
ALTER TABLE imagekit_files
ADD CONSTRAINT chk_imagekit_files_file_purpose_variant CHECK (
    (file_purpose IS NULL)
    OR (
        file_purpose = 'product_variant_image'
        AND entity_type = 'product_variant'
        AND entity_id <> ''
    )
    OR (
        file_purpose = 'customer_review_photo'
        AND entity_type = 'product_review'
        AND entity_id <> ''
    )
    OR (
        file_purpose = 'order_invoice_pdf'
        AND entity_type = 'order'
        AND entity_id <> ''
    )
    OR (
        file_purpose = 'option_value_image'
        AND entity_type = 'global_option_value'
        AND entity_id <> ''
    )
);
```

No new column, no backfill, no new index. Update `src/lib/Database/Dump/LATEST_SCHEMA.sql` with the widened enum and both CHECK constraints.

### 3.2 Image row shape

```text
id           img_<ULID>   via generateULID("img")
entity_type  "global_option_value"
entity_id    global_option_values.id
file_id      ImageKit fileId
url          ImageKit url
file_purpose "option_value_image"
file_name    uploaded file name
alt_text     global_option_values.value
sort_order   0
created_by   manager id
created_at   getCurrentDateTime()
updated_at   NULL
```

`source_image_id` stays `NULL`: this is an original upload, not a linked copy.

## 4. API contract

All routes use `requireManager()` and return `Cache-Control: no-store`. The manager rate limit (150 requests per minute under `/api/manager`) covers these paths; no new `src/proxy.ts` rule is needed.

### 4.1 Read: `GET /api/manager/product-studio/options`

- Each nested value adds `imageUrl: string | null`.
- Query the URL with the media lookup from D9. Read it in the same connection as the list.
- Update `GlobalOptionValue` in `src/utils/zod/product/manager.option.zod.ts` with `imageUrl: string | null`, and update the route JSDoc `@returns`.
- Add Product and Edit Product pickers receive `imageUrl` automatically because they read this endpoint.

### 4.2 Upload or replace: `POST /api/manager/product-studio/options/values/[valueId]/image`

- Params: `valueId` trimmed length 10–40.
- Body: multipart with `file` only. Non-multipart is 400.
- Load the value row (`id, option_id, value`) and answer 404 `VALUE_NOT_FOUND` when missing.
- Validate the file with `uploadImageParamsSchema` (`file`, `folder`, `fileNamePrefix: "option-value"`, `isPrivateFile: false`). Invalid file or over 15 MB returns 400 with details or the upload error status.
- Upload with `ImageKitService.upload(buffer, { folder, fileName, isPrivateFile: false })`.
- Transaction:
  1. Lock the value row with `SELECT id, option_id, value FROM global_option_values WHERE id = ? FOR UPDATE`; if it disappeared meanwhile, delete the uploaded file and answer 404.
  2. Read existing `imagekit_files` rows for `entity_type = 'global_option_value'`, `file_purpose = 'option_value_image'`, `entity_id = valueId`.
  3. Delete those rows.
  4. Insert the new row from §3.2.
  5. Commit.
- After commit: for every old row, call `ImageKitService.deleteFile(oldFileId, { userId: managerId, entityType: "IMAGEKIT_FILE", entityId: oldRow.id, metadata: { scope: "option-value-image-replace", optionId, valueId, fileId: oldFileId } })`. Failures are logged by the service and audited; they do not fail the replacement.
- Call `invalidateCollectionsCatalogueCache()`.
- Write one `FILE_UPLOADED` / `IMAGEKIT_FILE` audit row (`entityId` = new image row id, description names option, value and fileId), swallowing audit errors.
- Return 201 `{ ok: true, message: "Image uploaded", value: { id, value, imageUrl } }`.
- Errors: 400 invalid input or upload guard, 401, 403, 404 `VALUE_NOT_FOUND`, 500 `IMAGE_UPLOAD_FAILED` / `"Could not upload the image"`. Map `ImageKitUploadError` to its own status and message, like the media route. On any failure after upload and before commit, call `ImageKitService.deleteFile` for the new file.

### 4.3 Remove: `DELETE /api/manager/product-studio/options/values/[valueId]/image`

- Params: `valueId` trimmed length 10–40.
- Load the value; 404 `VALUE_NOT_FOUND` when missing.
- Read its image rows. When none exist, answer 200 `{ ok: true, message: "No image to remove", imageUrl: null }` and write nothing.
- Delete every ImageKit file with `deleteFileStrict` and the same context shape as the review delete route (`scope: "option-value-image-delete"`). If any returns false, answer 502 `IMAGE_DELETE_FAILED` and change nothing.
- Delete the `imagekit_files` rows.
- Call `invalidateCollectionsCatalogueCache()`.
- Write one `FILE_DELETED` / `IMAGEKIT_FILE` audit row, swallowing audit errors.
- Return 200 `{ ok: true, message: "Image removed", imageUrl: null }`.

### 4.4 Delete cleanup in existing routes

- `DELETE /api/manager/product-studio/options/values?id=`:
  - Keep the existing validation, `VALUE_SELECT` lookup, dead-link purge and 409 usage check unchanged. Do **not** touch images before the 409 check passes.
  - After it passes, select the value's `imagekit_files` rows and delete their ImageKit files with `deleteFileStrict`. On refusal answer 502 `IMAGE_DELETE_FAILED`; the value, its links and its image stay intact.
  - In the delete step, remove those `imagekit_files` rows and the `global_option_values` row together (same transaction or the same connection before the existing audit), then keep the existing `DELETE` / `OPTION_VALUE` audit and cache invalidation.
- `DELETE /api/manager/product-studio/options?id=`:
  - Keep the existing validation, dead-link purge, 409 usage check and 404 unchanged.
  - After the checks pass, load every image row whose `entity_id` is in the option's value ids. Delete all ImageKit files with `deleteFileStrict`; if any fails answer 502 `IMAGE_DELETE_FAILED` and change nothing.
  - Delete those `imagekit_files` rows, then delete the `global_options` row (values cascade as today), keeping the existing `DELETE` / `OPTION` audit with the value count and cache invalidation.
- Shared helpers for these reads and strict deletions live in one util, for example `src/utils/Product/ProductStudio/optionValueImage.util.ts`: `OPTION_VALUE_IMAGE_ENTITY`, `OPTION_VALUE_IMAGE_PURPOSE`, `loadValueImageRows`, `loadOptionImageRows`, `deleteImageFilesStrict`, `deleteImageRows`.

## 5. Manager UI (Options & values)

All changes stay inside `src/app/(components)/Pages/Manager/GlobalOptionsClient.tsx` plus one shared thumbnail component.

### 5.1 Value chip

- Keep the existing pill shape. Add a round thumbnail button on the left of the value name:
  - `imageUrl` present: small round photo, `object-cover`.
  - `imageUrl` null: neutral placeholder icon (`ImageIcon` or `Palette`), no text change.
- Clicking the thumbnail button opens `ValueImageModal` for that value (`optionId`, `optionName`, `value`).
- Clicking the value name still opens the rename modal. Clicking the X still opens the delete confirmation.
- Give the thumbnail button an `aria-label` with the value name, for example "Change image for Red". `title` carries the same hint.

### 5.2 `ValueImageModal`

- Header: option name as eyebrow, value name as title, Close button.
- Preview: square box (for example `h-32 w-32`) with the current image via `next/image` `fill` + `object-cover`, or the placeholder icon.
- Controls:
  - Hidden `<input type="file" accept="image/*">` triggered by the **Upload image** button (label **Replace image** when an image exists).
  - **Remove image** button when an image exists.
  - Status line while uploading or removing, and an error paragraph for failures.
  - **Cancel** / **Close** button. Escape and backdrop click close only when no request is running.
- Client flow:
  - On file pick, build `FormData` with `file` and `POST` to `/api/manager/product-studio/options/values/${encodeURIComponent(value.id)}/image` with `withCredentials: true`.
  - If the client can import `IMAGEKIT_MAX_FILE_BYTES` / `IMAGEKIT_MAX_FILE_LABEL` safely from `src/utils/Imagekit/imagekit.util.ts` without pulling server-only code, check the size before sending and show the same limit message. Otherwise rely on the server response.
  - On success: toast (`imageUploaded` / `imageRemoved`), call `load()` to refresh options, then close the modal.
  - On remove: `DELETE` the same path, then the same success path.
  - On failure: keep the modal open, show the server message with `getAxiosErrorMessage`, reset the loading state. Clear the file input value after each attempt so picking the same file again works.
- The page keeps per-modal loading state only; other option cards stay usable.

### 5.3 Copy

Add keys under `manager.options` in both `src/i18n/messages/en.json` and `hi.json`, for example:

- `valueImageTitle` ("Image for {value}")
- `valueImageHint` ("Shown as the thumbnail for this value.")
- `uploadImage` / `replaceImage` / `removeImage`
- `imageUploading` / `imageRemoving`
- `imageUploaded` / `imageRemoved`
- `imageUploadFailed` / `imageRemoveFailed`
- `valueImageAria` ("Change image for {value}")
- `noImageYet` ("No image yet")
- `imageAlt` can reuse the value name directly.

## 6. Thumbnail display in pickers and storefront

### 6.1 Shared component

- New `src/app/(components)/utils/OptionValueThumb.tsx` (`"use client"` not needed unless it uses hooks; a plain component is fine): props `{ imageUrl: string | null; alt: string; size?: "sm" | "md"; className?: string }`.
- Renders a `relative inline-flex shrink-0 overflow-hidden rounded-full` box with fixed classes (`h-4 w-4` for `sm`, `h-5 w-5` for `md`): `next/image` with `fill`, `sizes="20px"`, `className="object-cover"` when `imageUrl` is set; a centered `ImageIcon` (or `Palette`) otherwise.
- Must be safe inside the existing chips (flex, items-center, gap). The existing check icon, borders and selected styles around it stay unchanged.

### 6.2 Add Product (`AddProductClient.tsx`) and Edit Product (`EditProductClient.tsx`)

- `GlobalOptionValue` now carries `imageUrl`. In the value chip map, render `<OptionValueThumb imageUrl={value.imageUrl} alt={value.value} size="sm" />` before the value label in both screens.
- `SelectChip` in `AddProductClient.tsx` accepts an optional `imageUrl` prop and renders the thumb before the existing check/label. Edit Product has its own inline chip button; add the same thumb there.
- Selected state, aria-pressed, check mark and click behaviour stay the same.

### 6.3 Storefront product page

- `CollectionOption` in `src/types/Collection.types.ts` becomes `values: { id: string; value: string; imageUrl: string | null }[]`.
- `src/utils/Product/productDetail.util.ts`:
  - Extend `OptionValueRow` with `image_url: string | null`.
  - Extend the `optionValueRows` query so each `product_option_values` row joins its global value (`LEFT JOIN global_option_values gv ON gv.id = v.global_option_value_id` — check the exact column name on `product_option_values` before writing the query) and selects the id/purpose/URL lookup from D9 on `gv.id`.
  - Carry `imageUrl: row.image_url ?? null` into `valuesByOption`.
  - Update the route JSDoc in `src/app/api/public/collections/product/route.ts` to mention `imageUrl` in the `options` values.
- `CollectionProduct.tsx`: inside the option chip button, render `<OptionValueThumb imageUrl={value.imageUrl} alt={value.value} size="sm" />` before `{value.value}`. Keep the sold-out suffix, the disabled strike-through state and the selected styles unchanged.
- No change to product save routes: copied `product_option_values` rows always resolve the image through `global_option_value_id`. If an old row has no `global_option_value_id`, the left join yields null and the chip renders as today.

### 6.4 Manager product and variant chips (optional, Q3)

- If the owner wants thumbnails there too: add `imageUrl?: string | null` to `VariantOptionChoice` in `src/utils/zod/product/manager.productDetail.zod.ts`, select the URL through the copied row's global value id in the variant-value queries in `src/app/api/manager/product-studio/[id]/route.ts` and `src/app/api/manager/product-studio/[id]/variants/[variantId]/route.ts` (including the stock-sync candidate query if its chips should show images), and render `OptionValueThumb` in `ProductDetailClient.tsx` and `VariantDetailClient.tsx`. `StockSyncModal` joins labels into text; leave it as text.

## 7. Steps

### Step 1 — Migration and schema

- Add `src/lib/Database/Migrations/<ts>_imagekit_files_option_value_image.sql` using the guarded drop pattern and statements from §3.1. Make sure the constraint names match `chk_imagekit_files_file_purpose_variant` and `chk_imagekit_files_entity_type` exactly.
- Update `src/lib/Database/Dump/LATEST_SCHEMA.sql` (`file_purpose` enum plus the two CHECK constraints).
- No new index and no change to `global_option_values`.
- Check: reread the migration and schema diff. SQL runs are the owner's job at server start.

### Step 2 — Shared types, helpers and read API

- Add the image constants and helpers in `src/utils/Product/ProductStudio/optionValueImage.util.ts` (§4.4).
- Update `src/utils/zod/product/manager.option.zod.ts`: `GlobalOptionValue` gains `imageUrl: string | null`; add the small response type for the image routes if useful.
- Update `GET /api/manager/product-studio/options`: select each value's `image_url` with the D9 lookup; map it into `values`; update JSDoc.
- Check: `npx tsc --noEmit`, `npx eslint` on the touched files. Add/Edit Product screens still compile because they only read fields; the new field is additive.

### Step 3 — Image upload and remove route

- Add `src/app/api/manager/product-studio/options/values/[valueId]/image/route.ts` with `POST` and `DELETE` per §4.2 and §4.3.
- Use the multipart parse and `ImageKitUploadError` mapping style from `product-studio/media/route.ts`. Clean up the uploaded file on a failed database write.
- Check: `npx tsc --noEmit`, `npx eslint` on the new route and the util.

### Step 4 — Delete cleanup in existing option routes

- Update `src/app/api/manager/product-studio/options/values/route.ts` `DELETE`: strict image deletion after the usage check, remove `imagekit_files` rows with the value row, keep audit and cache invalidation.
- Update `src/app/api/manager/product-studio/options/route.ts` `DELETE`: collect all value image rows after the usage check, strict delete files, remove rows with the option delete, keep audit and cache invalidation.
- Check: `npx tsc --noEmit`, `npx eslint` on both route files.

### Step 5 — Options & values manager screen

- Add `src/app/(components)/utils/OptionValueThumb.tsx`.
- Update `GlobalOptionsClient.tsx`: value chips show the thumb and the image button; add `ValueImageModal`; add upload/replace/remove handlers; reload `load()` after success; add error and loading states.
- Add `manager.options` keys to `en.json` and `hi.json`.
- Check: `npx tsc --noEmit`, `npx eslint` on touched files, `npm run i18n:check`.

### Step 6 — Add/Edit Product and storefront thumbnails

- `AddProductClient.tsx` and `EditProductClient.tsx`: render `OptionValueThumb` in the value chips (§6.2).
- `src/types/Collection.types.ts`: add `imageUrl` to `CollectionOption.values`.
- `src/utils/Product/productDetail.util.ts`: extend `OptionValueRow` and the option-value query per §6.3; pass `imageUrl` into `options`.
- `CollectionProduct.tsx`: render the thumb in each option chip.
- Update the public product route JSDoc.
- Check: `npx tsc --noEmit`, `npx eslint` on touched files.

### Step 7 — Optional manager product/variant chips (only if Q3 is Yes)

- Extend `VariantOptionChoice` and the two variant-value queries plus the manager screens per §6.4.
- Check: `npx tsc --noEmit`, `npx eslint` on touched files.

### Step 8 — Cleanup, verification and handover

- Remove dead imports and unused types. Confirm every new error code has a UI path: `VALUE_NOT_FOUND`, `IMAGE_DELETE_FAILED`, upload guard messages, 500 messages.
- Confirm keyboard, Escape, backdrop click and body scroll on `ValueImageModal` match the other studio modals; check phone widths.
- Run `npx tsc --noEmit`, `npx eslint <all touched files>`, `npm run i18n:check`.
- Report changed files and commands run. Do not start the app. Hand over the checklist in §9.

### Step 9 — Documentation (only when the owner asks)

- `src/assets/docs` stays read-only until this step is requested.
- Then add the new surface to `README_THUMBNAILS.md` (entity `global_option_value`, purpose `option_value_image`, lookup rule and placeholder), update `README_PRODUCT_STUDIO.md` (option value images and the new route, remove any outdated options note if it conflicts), and update `README_COLLECTIONS.md` (storefront option chips now carry `imageUrl`).

## 8. Risks and notes

- This table is shared by products, reviews, invoices and now option values. The migration must widen both CHECK constraints in the same file, and must use the guarded drop block because TiDB setups that ignore CHECK constraints would otherwise fail the drop.
- `imagekit_files.file_purpose` is an ENUM; appending a value is safe for old rows. Never remove or reorder existing enum values in the migration.
- Upload happens before the database transaction. If the value is deleted mid-upload, the transaction lock check returns 404 and the server deletes the newly uploaded file. If the database write fails, the same cleanup runs. A failed cleanup of the old file during replace is logged and audited by `ImageKitService` and does not undo the new image.
- Removing and deleting use strict ImageKit deletion first, so a refused deletion keeps the database row and the value intact and answers 502. This is intentional: a row with a missing file is worse than a visible error the manager can retry.
- Option delete removes files for every value under it. If one refuses, the whole option delete stops before any database change. The manager can retry or delete the value separately.
- A value's image follows its stable `global_option_values.id`; renaming the value or the option does not move or rename the ImageKit file. The folder contains the ids, not the names.
- Existing products pick up a value's new image with no data change because their copied option values keep `global_option_value_id`. Products whose copied row has no global link simply show no thumbnail.
- `GET /api/manager/product-studio/options` is also used by Add/Edit Product. Adding `imageUrl` is additive; update the shared `GlobalOptionValue` type so both screens get it.
- The storefront option chip adds an image element inside a button. Keep the box sized (`relative` + fixed width/height) so the `fill` image never collapses, and keep the current ARIA state, disabled state and sold-out suffix.
- No new notification, no new audit entity type, no change to the site `global_values` table, and no change to global option creation or value renaming.
- Other TODO plans do not touch these files. The address-book plan touches orders and profile screens only; the discount plan touches cart, orders and discount tables only; the notification plan's active candidates do not include option values.

## 9. Manual QA checklist for the owner

- Run the app so the migration applies. Check `imagekit_files.file_purpose` includes `option_value_image` and both CHECK constraints include the new case.
- On `/manager/product-studio/options`, every value chip shows a placeholder thumbnail. Click the thumbnail for Color → Red: the modal opens with "No image yet".
- Upload a small image for Red. On success the modal closes, the toast appears, and the Red chip shows the round thumbnail. Reload the page; the thumbnail is still there.
- Replace Red's image. The new image shows. In ImageKit and the audit log, the old file is gone and a new upload entry exists.
- Remove Red's image. The chip returns to the placeholder. A second remove call answers 200 with no image to remove and writes no audit row.
- Try a file over 15 MB and a non-multipart request directly: both fail with the expected error and leave the current image untouched.
- Rename Red to "Crimson": the image stays attached. Rename the parent option: the image stays attached.
- Delete an unused value that has an image: value, `imagekit_files` row, and ImageKit file are all gone. If ImageKit deletion is forced to fail, the value and image row stay and the API answers 502.
- Try deleting a value that a product uses: 409 appears as today and its image stays intact.
- Delete an unused option with several value images: all files and rows are removed and the values cascade. Try deleting an option still used by a product: 409 as today, images untouched.
- Open Add Product and Edit Product. Value chips show the thumbnail next to the name for values that have an image; chips without an image look unchanged.
- Open a storefront product page that uses Color → Red. The option chip shows Red's thumbnail. Select another value; the chip states and variant change still work. A sold-out value keeps its strike-through and `sold out` suffix.
- A product created before an image was uploaded shows the thumbnail once the global value has an image.
- Check the site Global Values page (`/manager/global-values`): unchanged.
- Switch the UI to Hindi and confirm the new option-image copy appears and the layout still fits.

## 10. Open questions

1. Confirm that each value holds exactly **one** image, and a new upload replaces the old one (no gallery). Recommended: yes.
2. Confirm that images are optional for every value; a value without an image keeps working and shows a placeholder. Recommended: yes.
3. Should manager product overview and variant page chips also show the value thumbnail (Step 7), or only the Options & values screen, Add/Edit Product pickers and the storefront product page? Recommended: include them later as a small follow-up, not in the first pass.
4. Confirm the file limit is the same 15 MB and the same raster conversion as product photos (`uploadImageParamsSchema` + `ImageKitService`). Recommended: yes.
5. Confirm the upload modal opens from the value's thumbnail and the value name keeps opening rename. Or would you prefer a separate image button beside the name? Recommended: thumbnail button.

## 11. File index

### New files

| File | Purpose |
| --- | --- |
| `src/lib/Database/Migrations/<ts>_imagekit_files_option_value_image.sql` | Widens `imagekit_files` entity/purpose constraints for option value images |
| `src/app/api/manager/product-studio/options/values/[valueId]/image/route.ts` | `POST` upload/replace image, `DELETE` remove image |
| `src/utils/Product/ProductStudio/optionValueImage.util.ts` | Shared image-row reads and strict delete helpers |
| `src/app/(components)/utils/OptionValueThumb.tsx` | Shared round thumbnail with placeholder |

### Modified files

| File | Change |
| --- | --- |
| `src/lib/Database/Dump/LATEST_SCHEMA.sql` | New enum value, entity CHECK and purpose CHECK |
| `src/utils/zod/product/manager.option.zod.ts` | `GlobalOptionValue.imageUrl`, image response type |
| `src/app/api/manager/product-studio/options/route.ts` | List returns `imageUrl` per value; `DELETE` cleans value images |
| `src/app/api/manager/product-studio/options/values/route.ts` | `DELETE` cleans the value's image after the usage check |
| `src/app/(components)/Pages/Manager/GlobalOptionsClient.tsx` | Value thumbnails, image modal, upload/replace/remove handlers |
| `src/app/(components)/Pages/Manager/AddProductClient.tsx` | Thumbnail in value chips |
| `src/app/(components)/Pages/Manager/EditProductClient.tsx` | Thumbnail in value chips |
| `src/types/Collection.types.ts` | `imageUrl` on `CollectionOption.values` |
| `src/utils/Product/productDetail.util.ts` | Reads the global value image URL into storefront options |
| `src/app/api/public/collections/product/route.ts` | JSDoc update for `imageUrl` in options |
| `src/app/(components)/Pages/CollectionProduct.tsx` | Thumbnail in storefront option chips |
| `src/i18n/messages/en.json`, `hi.json` | Option image copy under `manager.options` |
| `src/utils/zod/product/manager.productDetail.zod.ts` (optional Step 7) | `imageUrl` on `VariantOptionChoice` |
| `src/app/api/manager/product-studio/[id]/route.ts` (optional Step 7) | Variant option images in manager overview |
| `src/app/api/manager/product-studio/[id]/variants/[variantId]/route.ts` (optional Step 7) | Variant option images on the variant page |
| `src/app/(components)/Pages/Manager/ProductDetailClient.tsx` (optional Step 7) | Thumbnail in variant chips |
| `src/app/(components)/Pages/Manager/VariantDetailClient.tsx` (optional Step 7) | Thumbnail in option chips |
